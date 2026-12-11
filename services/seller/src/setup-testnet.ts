import { config as loadEnv } from "dotenv";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import {
  Asset,
  BASE_FEE,
  Horizon,
  Keypair,
  Networks,
  Operation,
  TransactionBuilder,
} from "@stellar/stellar-sdk";

const ENV_FILE = ".env";
loadEnv({ path: ENV_FILE, quiet: true });
if ((process.env.X402_NETWORK ?? "stellar:testnet") !== "stellar:testnet") {
  throw new Error("Refusing setup: X402_NETWORK must be stellar:testnet");
}

const horizonUrl = process.env.STELLAR_HORIZON_URL ?? "https://horizon-testnet.stellar.org";
const issuer =
  process.env.USDC_ISSUER ?? "GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5";
const horizon = new Horizon.Server(horizonUrl);
const usdc = new Asset("USDC", issuer);

const payer = process.env.STELLAR_PRIVATE_KEY
  ? Keypair.fromSecret(process.env.STELLAR_PRIVATE_KEY)
  : Keypair.random();
const recipient = process.env.RECIPIENT_SECRET_KEY
  ? Keypair.fromSecret(process.env.RECIPIENT_SECRET_KEY)
  : Keypair.random();

// Persist before network operations so a transient faucet/RPC failure cannot lose keys.
// This file is gitignored and created owner-only. Never print its secret values.
const existing = existsSync(ENV_FILE) ? readFileSync(ENV_FILE, "utf8") : "";
const settings: Record<string, string> = {
  X402_NETWORK: "stellar:testnet",
  X402_FACILITATOR_URL: process.env.X402_FACILITATOR_URL ?? "https://x402.org/facilitator",
  STELLAR_RPC_URL: process.env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
  STELLAR_HORIZON_URL: horizonUrl,
  STELLAR_NETWORK_PASSPHRASE: Networks.TESTNET,
  USDC_ISSUER: issuer,
  USDC_CONTRACT_ID:
    process.env.USDC_CONTRACT_ID ?? "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
  STELLAR_PRIVATE_KEY: payer.secret(),
  RECIPIENT_SECRET_KEY: recipient.secret(),
  STELLAR_RECIPIENT: recipient.publicKey(),
  SELLER_RESOURCE_URL:
    process.env.SELLER_RESOURCE_URL ?? "http://localhost:4021/api/market/market-data",
};
let updated = existing;
for (const [key, value] of Object.entries(settings)) {
  const line = `${key}=${value}`;
  const pattern = new RegExp(`^${key}=.*$`, "m");
  updated = pattern.test(updated)
    ? updated.replace(pattern, line)
    : `${updated.trimEnd()}\n${line}`;
}
writeFileSync(ENV_FILE, `${updated.trimStart()}\n`, { mode: 0o600 });

async function ensureFunded(keypair: Keypair): Promise<void> {
  try {
    await horizon.loadAccount(keypair.publicKey());
    return;
  } catch {
    // Account absent: Friendbot creates it. No secret material enters the URL.
  }
  const url = new URL("https://friendbot.stellar.org/");
  url.searchParams.set("addr", keypair.publicKey());
  const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
  if (!response.ok) throw new Error(`Friendbot failed with HTTP ${response.status}`);
  await horizon.loadAccount(keypair.publicKey());
}

async function ensureTrustline(keypair: Keypair): Promise<void> {
  const account = await horizon.loadAccount(keypair.publicKey());
  const hasTrustline = account.balances.some(
    balance =>
      balance.asset_type !== "native" &&
      "asset_code" in balance &&
      balance.asset_code === "USDC" &&
      balance.asset_issuer === issuer,
  );
  if (hasTrustline) return;
  const transaction = new TransactionBuilder(account, {
    fee: BASE_FEE,
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(Operation.changeTrust({ asset: usdc }))
    .setTimeout(60)
    .build();
  transaction.sign(keypair);
  const result = await horizon.submitTransaction(transaction);
  if (!result.successful) throw new Error("USDC trustline transaction was not successful");
}

for (const [label, keypair] of [
  ["payer", payer],
  ["recipient", recipient],
] as const) {
  await ensureFunded(keypair);
  await ensureTrustline(keypair);
  console.log(`${label}: ${keypair.publicKey()} — testnet XLM account and USDC trustline ready`);
}
console.log(`Secrets written only to ${ENV_FILE} (gitignored, mode 0600).`);
console.log(
  "MANUAL: open https://faucet.circle.com/, choose Stellar testnet, paste the payer G... above, complete Captcha and request USDC.",
);
