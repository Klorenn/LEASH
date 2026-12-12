import { config as loadEnv } from "dotenv";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { open, readFile } from "node:fs/promises";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { resolve } from "node:path";
import {
  Account,
  Address,
  BASE_FEE,
  Contract,
  Keypair,
  Networks,
  StrKey,
  Transaction,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import {
  decodePaymentRequiredHeader,
  decodePaymentResponseHeader,
  decodePaymentSignatureHeader,
  encodePaymentSignatureHeader,
} from "@x402/core/http";
import type { PaymentPayload, PaymentRequired } from "@x402/core/types";
import { challengeFields, x402ChallengeHash } from "./challenge";
import { challengeScVal, LEASH_SETTLEMENT } from "./leash-settlement";

loadEnv({ quiet: true });

const TESTNET = "stellar:testnet";
const HASH = /^[0-9a-f]{64}$/;
const RPC_TIMEOUT = 15_000;
const MAX_CONFIRMATION_WAIT = 90_000;

type RecordValue = Record<string, unknown>;

function record(value: unknown): RecordValue {
  if (value && typeof value === "object" && !Array.isArray(value)) return value as RecordValue;
  throw new Error("Invalid contract response");
}

function integer(value: unknown): bigint {
  if (typeof value === "bigint") return value;
  if (typeof value === "number" && Number.isSafeInteger(value)) return BigInt(value);
  throw new Error("Invalid contract integer");
}

function address(value: unknown): string {
  if (
    typeof value === "string" &&
    (StrKey.isValidContract(value) || StrKey.isValidEd25519PublicKey(value))
  )
    return value;
  throw new Error("Invalid Stellar address");
}

function bytes(value: unknown, length: number): Buffer {
  if (value instanceof Uint8Array && value.length === length) return Buffer.from(value);
  throw new Error("Invalid contract byte string");
}

function digest(...parts: (string | Buffer)[]): Buffer {
  const hash = createHash("sha256");
  for (const part of parts) hash.update(part);
  return hash.digest();
}

function addressBytes(strkey: string) {
  const contract = StrKey.isValidContract(strkey);
  return {
    address_type: contract ? 1 : 0,
    address_key: [
      ...(contract ? StrKey.decodeContract(strkey) : StrKey.decodeEd25519PublicKey(strkey)),
    ],
  };
}

function littleEndian(value: bigint, size: number): Buffer {
  if (value < 0n || value >= 1n << BigInt(size * 8))
    throw new Error("Unsigned integer out of range");
  const result = Buffer.alloc(size);
  for (let index = 0; index < size; index++)
    result[index] = Number((value >> BigInt(index * 8)) & 255n);
  return result;
}

function fieldsScVal(fields: Record<string, xdr.ScVal>): xdr.ScVal {
  return xdr.ScVal.scvMap(
    Object.entries(fields)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })),
  );
}

function resourceUrl(): string {
  const url = new URL(
    process.env.SELLER_RESOURCE_URL ?? "http://localhost:4021/api/market/market-data",
  );
  const loopback = ["127.0.0.1", "[::1]", "localhost"].includes(url.hostname);
  if (
    (url.protocol !== "https:" && !(loopback && url.protocol === "http:")) ||
    url.username ||
    url.password
  ) {
    throw new Error("Use an HTTPS seller URL or a local HTTP seller");
  }
  return url.href;
}

async function getChallenge(url: string, account: string): Promise<PaymentRequired> {
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(RPC_TIMEOUT),
  });
  const header = response.headers.get("PAYMENT-REQUIRED");
  if (response.status !== 402 || !header)
    throw new Error("Seller did not return an x402 challenge");
  const required = decodePaymentRequiredHeader(header);
  const offered = required.accepts[0];
  const challenge = challengeFields(required);
  const amount = BigInt(challenge.amount);
  const maximum = BigInt(process.env.X402_AMOUNT_ATOMIC ?? "10000");
  if (
    required.x402Version !== 2 ||
    challenge.resource !== url ||
    challenge.network !== TESTNET ||
    challenge.scheme !== "exact" ||
    !/^[1-9][0-9]*$/.test(challenge.amount) ||
    amount > maximum ||
    amount >= 1n << 127n ||
    offered?.extra.leashAccount !== account ||
    offered.extra.leashSettlement !== LEASH_SETTLEMENT ||
    !/^[0-9a-f]{64}$/.test(String(offered.extra.leashDeliveryToken)) ||
    offered.extra.leashChallengeHash !== x402ChallengeHash(required)
  )
    throw new Error("Seller challenge does not match the configured Leash purchase");
  return required;
}

async function readState(server: rpc.Server, signer: Keypair, account: string) {
  const payer = await server.getAccount(signer.publicKey());
  function invoke(contractId: string, name: string, ...args: xdr.ScVal[]) {
    const tx = new TransactionBuilder(new Account(payer.accountId(), payer.sequenceNumber()), {
      fee: BASE_FEE,
      networkPassphrase: Networks.TESTNET,
    })
      .addOperation(new Contract(contractId).call(name, ...args))
      .setTimeout(30)
      .build();
    return server.simulateTransaction(tx).then(simulation => {
      if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) {
        throw new Error(`Unable to read ${name} from Stellar RPC`);
      }
      return {
        value: scValToNative(simulation.result.retval) as unknown,
        ledger: simulation.latestLedger,
      };
    });
  }

  for (let attempt = 0; attempt < 4; attempt++) {
    const latest = await server.getLatestLedger();
    const timestamp = BigInt(latest.closeTime);
    const [configResult, policyResult, spendingResult] = await Promise.all([
      invoke(account, "config"),
      invoke(account, "active_policy"),
      invoke(
        account,
        "spending",
        new Address(signer.publicKey()).toScVal(),
        nativeToScVal(timestamp / 86_400n, { type: "u64" }),
      ),
    ]);
    if (
      [configResult, policyResult, spendingResult].some(result => result.ledger !== latest.sequence)
    )
      continue;
    const config = record(configResult.value);
    const policy = record(policyResult.value);
    const rules = record(policy.rules);
    if (
      config.agent !== signer.publicKey() ||
      config.paused !== false ||
      config.agent_revoked !== false ||
      rules.active !== true
    ) {
      throw new Error("The configured signer cannot execute this policy");
    }
    const asset = rules.oracle_asset;
    if (!Array.isArray(asset) || asset.length !== 2) throw new Error("Unrecognized oracle asset");
    const oracleAsset = xdr.ScVal.scvVec([
      nativeToScVal(asset[0], { type: "symbol" }),
      asset[0] === "Stellar"
        ? new Address(address(asset[1])).toScVal()
        : nativeToScVal(asset[1], { type: "symbol" }),
    ]);
    const oracle = await invoke(address(config.oracle), "lastprice", oracleAsset);
    if (oracle.ledger !== latest.sequence) continue;
    return {
      config,
      policy,
      rules,
      timestamp,
      spent: integer(spendingResult.value),
      quote: record(oracle.value),
    };
  }
  throw new Error("Stellar ledger moved during each policy read. Request a fresh quote and retry");
}

function proverInput(
  required: PaymentRequired,
  account: string,
  signer: Keypair,
  state: Awaited<ReturnType<typeof readState>>,
) {
  const challenge = challengeFields(required);
  const { config, policy, rules, timestamp, spent, quote } = state;
  const allowlist = rules.allowed_recipients;
  const amount = BigInt(challenge.amount);
  const dailyLimit = integer(rules.daily_limit);
  if (
    !Array.isArray(allowlist) ||
    !allowlist.includes(challenge.payTo) ||
    config.allowed_asset !== challenge.asset ||
    policy.allowed_asset !== challenge.asset ||
    policy.agent !== signer.publicKey() ||
    spent + amount > dailyLimit
  ) {
    throw new Error("Seller payment falls outside the active policy");
  }

  const deadline = BigInt(challenge.expiration);
  if (deadline <= timestamp + 20n) throw new Error("Seller challenge expires too soon to submit");
  const nonceBytes = randomBytes(16);
  const nonce = BigInt(`0x${Buffer.from(nonceBytes).reverse().toString("hex")}`);
  const version = integer(policy.version);
  const window = timestamp / 86_400n;
  const domain = digest("leash/policy-payment/v1");
  const network = digest(TESTNET);
  const addresses = [account, signer.publicKey(), challenge.asset, challenge.payTo].map(
    addressBytes,
  );
  const [smartAccount, agent, asset, recipient] = addresses;
  const challengeHash = Buffer.from(x402ChallengeHash(required), "hex");
  const policyHash = bytes(policy.policy_hash, 32);
  const actionHash = digest(
    "leash:action:v1\0",
    domain,
    network,
    ...addresses.map(item => Buffer.from([item.address_type, ...item.address_key])),
    littleEndian(amount, 16),
    challengeHash,
    policyHash,
    littleEndian(version, 8),
    littleEndian(window, 8),
    nonceBytes,
    littleEndian(deadline, 8),
  );
  return {
    intent: {
      domain_separator: [...domain],
      network_id: [...network],
      smart_account: smartAccount,
      agent,
      asset,
      recipient,
      amount,
      x402_challenge_hash: [...challengeHash],
      policy_hash: [...policyHash],
      policy_version: version,
      spending_window: window,
      nonce,
      deadline,
      action_hash: [...actionHash],
    },
    policy: {
      version,
      network_id: [...network],
      smart_account: smartAccount,
      agent,
      allowed_asset: asset,
      allowed_recipients: allowlist.map(item => addressBytes(address(item))),
      daily_limit: dailyLimit,
      reference_price: integer(rules.reference_price),
      max_price_drop_bps: integer(rules.max_price_drop_bps),
      max_oracle_age: integer(rules.max_oracle_age),
      allowed_clock_skew: integer(rules.allowed_clock_skew),
    },
    challenge,
    oracle: { price: integer(quote.price), timestamp: integer(quote.timestamp) },
    ledger_timestamp: timestamp,
    spent_before: spent,
    expected_nonce: nonce,
  };
}

async function prove(input: ReturnType<typeof proverInput>, imageId: string) {
  const noir = process.env.LEASH_PROVER_MODE === "noir";
  const script = fileURLToPath(new URL("../../../circuits/policy-noir/prove.mjs", import.meta.url));
  const command = noir ? process.execPath : process.env.LEASH_PROVER_BIN;
  if (!command) throw new Error("Set LEASH_PROVER_BIN to the built leash-agent executable");
  const timeout = Number(process.env.LEASH_PROVER_TIMEOUT_SECONDS ?? "600");
  if (!Number.isSafeInteger(timeout) || timeout < 1 || timeout > 3600)
    throw new Error("Invalid prover timeout");

  // Node 24 emits exact JSON integer tokens for Rust's u128/i128 fields.
  const json = JSON as typeof JSON & { rawJSON(text: string): object };
  const serialized = JSON.stringify(input, (_key, value: unknown) =>
    typeof value === "bigint" ? (noir ? value.toString() : json.rawJSON(value.toString())) : value,
  );
  const stdout = await new Promise<string>((resolve, reject) => {
    const env = { ...process.env };
    delete env.STELLAR_PRIVATE_KEY;
    delete env.RECIPIENT_SECRET_KEY;
    delete env.LEASH_DELIVERY_KEY;
    const child = spawn(command, [...(noir ? [script] : []), "prove", "--input", "-"], {
      env,
      stdio: ["pipe", "pipe", "inherit"],
    });
    const timer = setTimeout(() => {
      child.kill("SIGKILL");
      reject(new Error("Leash prover timed out"));
    }, timeout * 1000);
    let output = "";
    child.stdout.setEncoding("utf8").on("data", (chunk: string) => {
      output += chunk;
      if (output.length > 32_768) {
        child.kill("SIGKILL");
        reject(new Error("Unexpectedly large prover output"));
      }
    });
    child.stdin.on("error", reject);
    child.stdin.end(serialized);
    child.on("error", error => {
      clearTimeout(timer);
      reject(error);
    });
    child.on("close", status => {
      clearTimeout(timer);
      if (status === 0) resolve(output);
      else reject(new Error("Leash prover failed"));
    });
  });
  const result = record(JSON.parse(stdout) as unknown);
  if (
    result.image_id !== imageId ||
    typeof result.journal !== "string" ||
    !/^[0-9a-f]{820}$/.test(result.journal) ||
    typeof result.seal !== "string" ||
    !(noir ? /^[0-9a-f]{29184}$/ : /^[0-9a-f]{520}$/).test(result.seal)
  )
    throw new Error("Prover output does not match the deployed verifier configuration");
  const journal = Buffer.from(result.journal, "hex");
  if (!journal.subarray(378).equals(Buffer.from(input.intent.action_hash))) {
    throw new Error("Prover journal differs from the requested payment");
  }
  return { journal, seal: Buffer.from(result.seal, "hex") };
}

async function deliver(url: string, payload: PaymentPayload) {
  const start = Date.now();
  do {
    const response = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(RPC_TIMEOUT),
      headers: { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload) },
    });
    if (response.status === 200) {
      const result = record(await response.json());
      const settlement = record(result.settlement);
      const header = response.headers.get("PAYMENT-RESPONSE");
      if (!header) throw new Error("Seller omitted the x402 settlement receipt");
      const responseReceipt = decodePaymentResponseHeader(header);
      if (
        responseReceipt.success !== true ||
        responseReceipt.transaction !== payload.payload.transactionHash ||
        responseReceipt.network !== TESTNET ||
        responseReceipt.payer !== payload.accepted.extra.leashAccount ||
        settlement.transaction !== payload.payload.transactionHash ||
        settlement.network !== TESTNET ||
        !Number.isSafeInteger(settlement.ledger) ||
        Number(settlement.ledger) <= 0 ||
        result.x402ChallengeHash !== payload.accepted.extra.leashChallengeHash ||
        !result.data
      )
        throw new Error("Seller delivery response does not match the submitted payment");
      console.log(
        JSON.stringify({
          status: "delivered",
          network: TESTNET,
          transaction: settlement.transaction,
          ledger: settlement.ledger,
          challengeHash: result.x402ChallengeHash,
          data: result.data,
        }),
      );
      return;
    }
    if (![202, 409, 502, 503, 504].includes(response.status))
      throw new Error(`Seller refused receipt (HTTP ${response.status})`);
    await delay(2500);
  } while (Date.now() - start < MAX_CONFIRMATION_WAIT);
  throw new Error("Timed out waiting for seller delivery. Resume with the saved receipt file");
}

async function testnetServer() {
  const server = new rpc.Server(
    process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
    { timeout: RPC_TIMEOUT },
  );
  if ((await server.getNetwork()).passphrase !== String(Networks.TESTNET)) {
    throw new Error("Leash buyer requires Testnet");
  }
  return server;
}

async function submitPayment(server: rpc.Server, transaction: Transaction) {
  const submission = await server.sendTransaction(transaction);
  if (submission.status !== "PENDING" && submission.status !== "DUPLICATE") {
    throw new Error(
      `RPC did not accept submission (${submission.status}). Check the saved receipt before starting another payment`,
    );
  }
}

async function resumePayment(url: string, path: string) {
  const saved = record(JSON.parse(await readFile(path, "utf8")) as unknown);
  if (saved.url !== url || typeof saved.payment !== "string") {
    throw new Error("Resume receipt does not belong to this seller");
  }
  const payload = decodePaymentSignatureHeader(saved.payment);
  const hash = payload.payload.transactionHash;
  if (typeof hash !== "string" || !HASH.test(hash))
    throw new Error("Invalid saved transaction hash");
  if (typeof saved.signedXdr === "string") {
    const transaction = TransactionBuilder.fromXDR(saved.signedXdr, Networks.TESTNET);
    if (
      !(transaction instanceof Transaction) ||
      Buffer.from(transaction.hash()).toString("hex") !== hash
    ) {
      throw new Error("Saved transaction does not match this receipt");
    }
    const server = await testnetServer();
    const result = await server.getTransaction(hash);
    if (result.status === rpc.Api.GetTransactionStatus.FAILED) {
      throw new Error("The saved transaction failed on Testnet");
    }
    if (result.status === rpc.Api.GetTransactionStatus.NOT_FOUND) {
      const expiry = Number(transaction.timeBounds?.maxTime ?? 0);
      if (!Number.isSafeInteger(expiry) || expiry <= Math.floor(Date.now() / 1000)) {
        throw new Error("Saved transaction is expired and absent from Stellar RPC");
      }
      await submitPayment(server, transaction);
    }
  }
  await deliver(url, payload);
}

export async function prepareNoirPayment(agentAddress: string, challengeOffer?: PaymentRequired) {
  if (!StrKey.isValidEd25519PublicKey(agentAddress))
    throw new Error("Invalid Stellar agent address");
  const account = process.env.LEASH_ACCOUNT_CONTRACT_ID ?? "";
  if (!StrKey.isValidContract(account)) throw new Error("Leash account is not configured");
  const signer = Keypair.fromPublicKey(agentAddress);
  const server = await testnetServer();
  const required = challengeOffer ?? (await getChallenge(resourceUrl(), account));
  const state = await readState(server, signer, account);
  const input = proverInput(required, account, signer, state);
  const { journal, seal } = await prove(input, bytes(state.config.image_id, 32).toString("hex"));
  const { intent } = input;
  const tx = new TransactionBuilder(await server.getAccount(agentAddress), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      new Contract(account).call(
        "execute_payment",
        fieldsScVal({
          agent: new Address(agentAddress).toScVal(),
          recipient: new Address(input.challenge.payTo).toScVal(),
          asset: new Address(input.challenge.asset).toScVal(),
          amount: nativeToScVal(intent.amount, { type: "i128" }),
          policy_version: nativeToScVal(intent.policy_version, { type: "u64" }),
          nonce: nativeToScVal(intent.nonce, { type: "u128" }),
          deadline: nativeToScVal(intent.deadline, { type: "u64" }),
        }),
        challengeScVal(required),
        xdr.ScVal.scvBytes(journal),
        xdr.ScVal.scvBytes(seal),
      ),
    )
    .setTimebounds(0, input.challenge.expiration)
    .build();
  const prepared = await server.prepareTransaction(tx);
  return {
    xdr: prepared.toXDR(),
    hash: Buffer.from(prepared.hash()).toString("hex"),
    expiresAt: input.challenge.expiration,
    paymentRequired: required,
  };
}

export async function submitPreparedNoirPayment(
  signedXdr: string,
  isPrepared: (hash: string) => boolean,
) {
  if (signedXdr.length > 32_000) throw new Error("Signed transaction is too large");
  const transaction = TransactionBuilder.fromXDR(signedXdr, Networks.TESTNET);
  if (!(transaction instanceof Transaction) || transaction.signatures.length === 0)
    throw new Error("Expected a wallet-signed Testnet transaction");
  const hash = Buffer.from(transaction.hash()).toString("hex");
  if (!isPrepared(hash)) throw new Error("Prepare this Leash payment again before signing");
  const expiration = Number(transaction.timeBounds?.maxTime ?? 0);
  if (!Number.isSafeInteger(expiration) || expiration <= Math.floor(Date.now() / 1000))
    throw new Error("Prepared payment has expired");
  const server = await testnetServer();
  const submission = await server.sendTransaction(transaction);
  if (submission.status !== "PENDING" && submission.status !== "DUPLICATE")
    throw new Error(`Stellar RPC rejected the payment (${submission.status})`);
  return { hash };
}

async function main() {
  const url = resourceUrl();
  const [resume, path, ...extra] = process.argv.slice(2);
  if (resume === "--resume" && path && extra.length === 0) {
    await resumePayment(url, path);
    return;
  }
  if (resume !== undefined)
    throw new Error("Usage: npm run buyer:leash -- [--resume RECEIPT_FILE]");
  const receiptPath = process.env.LEASH_RECEIPT_FILE;
  if (!receiptPath)
    throw new Error("Set LEASH_RECEIPT_FILE to a new local file for delivery recovery");
  const secret = process.env.STELLAR_PRIVATE_KEY;
  if (!secret) throw new Error("STELLAR_PRIVATE_KEY is required");
  const signer = Keypair.fromSecret(secret);
  const account = process.env.LEASH_ACCOUNT_CONTRACT_ID ?? "";
  if (!StrKey.isValidContract(account))
    throw new Error("Set LEASH_ACCOUNT_CONTRACT_ID to the deployed contract");

  const server = await testnetServer();
  const required = await getChallenge(url, account);
  const state = await readState(server, signer, account);
  const input = proverInput(required, account, signer, state);
  const { journal, seal } = await prove(input, bytes(state.config.image_id, 32).toString("hex"));
  const { intent } = input;
  const tx = new TransactionBuilder(await server.getAccount(signer.publicKey()), {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      new Contract(account).call(
        "execute_payment",
        fieldsScVal({
          agent: new Address(signer.publicKey()).toScVal(),
          recipient: new Address(input.challenge.payTo).toScVal(),
          asset: new Address(input.challenge.asset).toScVal(),
          amount: nativeToScVal(intent.amount, { type: "i128" }),
          policy_version: nativeToScVal(intent.policy_version, { type: "u64" }),
          nonce: nativeToScVal(intent.nonce, { type: "u128" }),
          deadline: nativeToScVal(intent.deadline, { type: "u64" }),
        }),
        challengeScVal(required),
        xdr.ScVal.scvBytes(journal),
        xdr.ScVal.scvBytes(seal),
      ),
    )
    .setTimebounds(0, input.challenge.expiration)
    .build();
  // The transaction source is the registered agent. Its envelope signature authorizes
  // only this invocation. prepareTransaction simulates again against live contract state.
  const prepared = await server.prepareTransaction(tx);
  prepared.sign(signer);
  const hash = Buffer.from(prepared.hash()).toString("hex");
  if (!HASH.test(hash)) throw new Error("Failed to derive the transaction hash");
  const payload: PaymentPayload = {
    x402Version: 2,
    accepted: required.accepts[0]!,
    resource: required.resource,
    payload: { transactionHash: hash },
  };
  const receipt = await open(receiptPath, "wx", 0o600);
  try {
    await receipt.writeFile(
      JSON.stringify({
        url,
        payment: encodePaymentSignatureHeader(payload),
        signedXdr: prepared.toXDR(),
      }),
    );
    await receipt.sync();
  } finally {
    await receipt.close();
  }
  await submitPayment(server, prepared);
  await deliver(url, payload);
}

if (process.argv[1] && resolve(fileURLToPath(import.meta.url)) === resolve(process.argv[1])) {
  try {
    await main();
  } catch (error) {
    const secret = process.env.STELLAR_PRIVATE_KEY;
    const message = error instanceof Error ? error.message : "Buyer failed";
    console.error(secret ? message.replaceAll(secret, "[REDACTED]") : message);
    process.exitCode = 1;
  }
}
