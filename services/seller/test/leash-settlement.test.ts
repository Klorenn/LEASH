import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { afterEach, it } from "node:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import {
  Account,
  Address,
  Contract,
  Networks,
  StrKey,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  xdr,
} from "@stellar/stellar-sdk";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { PaymentRequired } from "@x402/core/types";
import { challengeFields, sealChallenge } from "../src/challenge";
import { challengeScVal, LEASH_SETTLEMENT, verifyLeashSettlement } from "../src/leash-settlement";
import { createSeller } from "../src/seller";

const account = StrKey.encodeContract(Buffer.alloc(32, 1));
const asset = StrKey.encodeContract(Buffer.alloc(32, 2));
const recipient = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3));
const agent = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 4));
const resource = "http://seller.test/api/market/market-data";
const amount = "10000";

function scMap(fields: [string, xdr.ScVal][]): xdr.ScVal {
  return xdr.ScVal.scvMap(
    fields.map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })),
  );
}

function receipt(
  required: PaymentRequired,
  options: { wrongEmitter?: boolean; wrongAmount?: boolean; wrongChallenge?: boolean } = {},
) {
  const challenge = challengeFields(required);
  const submitted = structuredClone(required);
  if (options.wrongChallenge) submitted.resource.url += "/different";
  const tx = new TransactionBuilder(new Account(agent, "0"), {
    fee: "100",
    networkPassphrase: Networks.TESTNET,
  })
    .addOperation(
      new Contract(account).call(
        "execute_payment",
        scMap([["agent", new Address(agent).toScVal()]]),
        challengeScVal(submitted),
        xdr.ScVal.scvBytes(Buffer.alloc(410)),
        xdr.ScVal.scvBytes(Buffer.alloc(260)),
      ),
    )
    .setTimeout(60)
    .build();
  const hash = Buffer.from(tx.hash()).toString("hex");
  const event = new xdr.ContractEvent({
    ext: xdr.ExtensionPoint.v0(),
    contractId: new xdr.ContractId(StrKey.decodeContract(options.wrongEmitter ? asset : account)),
    type: xdr.ContractEventType.contract,
    body: xdr.ContractEventBody.v0(
      new xdr.ContractEventV0({
        topics: [
          xdr.ScVal.scvSymbol("payment_executed"),
          xdr.ScVal.scvBytes(createHash("sha256").update(challenge.identifier).digest()),
          new Address(agent).toScVal(),
        ],
        data: scMap([
          ["amount", nativeToScVal(options.wrongAmount ? 1n : BigInt(amount), { type: "i128" })],
          ["asset", new Address(asset).toScVal()],
          ["recipient", new Address(recipient).toScVal()],
        ]),
      }),
    ),
  });
  const resultMetaXdr = xdr.TransactionMeta.v4(
    new xdr.TransactionMetaV4({
      ext: xdr.ExtensionPoint.v0(),
      txChangesBefore: [],
      txChangesAfter: [],
      operations: [
        new xdr.OperationMetaV2({ ext: xdr.ExtensionPoint.v0(), changes: [], events: [event] }),
      ],
      sorobanMeta: null,
      events: [],
      diagnosticEvents: [],
    }),
  );
  const result: rpc.Api.GetSuccessfulTransactionResponse = {
    status: rpc.Api.GetTransactionStatus.SUCCESS,
    txHash: hash,
    ledger: 531,
    latestLedger: 531,
    latestLedgerCloseTime: 1001,
    oldestLedger: 1,
    oldestLedgerCloseTime: 200,
    createdAt: 1001,
    applicationOrder: 1,
    feeBump: false,
    envelopeXdr: tx.toEnvelope(),
    resultMetaXdr,
    resultXdr: xdr.TransactionResult.fromXdr("AAAAAAAAAGQAAAAAAAAAAAAAAAA=", "base64"),
    events: { contractEventsXdr: [[event]], transactionEventsXdr: [] },
  };
  return result;
}

function requirement(): PaymentRequired {
  return sealChallenge({
    x402Version: 2,
    resource: { url: resource },
    accepts: [
      {
        scheme: "exact",
        network: "stellar:testnet",
        asset,
        payTo: recipient,
        amount,
        maxTimeoutSeconds: 300,
        extra: { leashChallengeId: "challenge", leashExpiresAt: 1300 },
      },
    ],
  });
}

it("confirms only the exact successful Leash invocation and committed payment event", async () => {
  const required = requirement();
  const good = receipt(required, {});
  const verified = await verifyLeashSettlement(
    { getTransaction: () => Promise.resolve(good) },
    account,
    good.txHash,
    required,
  );
  assert.deepEqual(verified, {
    status: "confirmed",
    ledger: 531,
    settlement: {
      success: true,
      transaction: good.txHash,
      network: "stellar:testnet",
      payer: account,
    },
  });
  for (const options of [{ wrongEmitter: true }, { wrongAmount: true }, { wrongChallenge: true }]) {
    const bad = receipt(required, options);
    assert.deepEqual(
      await verifyLeashSettlement(
        { getTransaction: () => Promise.resolve(bad) },
        account,
        bad.txHash,
        required,
      ),
      { status: "invalid" },
    );
  }
  const late = { ...good, createdAt: 1300 };
  assert.deepEqual(
    await verifyLeashSettlement(
      { getTransaction: () => Promise.resolve(late) },
      account,
      late.txHash,
      required,
    ),
    { status: "invalid" },
  );
});

let server: Server | undefined;
afterEach(() => server?.close());

it("returns no paid data before confirmed receipt and allows idempotent recovery after challenge expiry", async () => {
  let now = 1000;
  const chain: { result?: rpc.Api.GetTransactionResponse } = {};
  const newSeller = () =>
    createSeller(
      {
        network: "stellar:testnet",
        recipient,
        asset,
        amountAtomic: amount,
        resourceUrl: resource,
        maxTimeoutSeconds: 300,
        port: 0,
        facilitatorUrl: "https://example.invalid",
        leash: { account, rpcUrl: "https://example.invalid", deliveryKey: Buffer.alloc(32, 91) },
      },
      {
        nowSeconds: () => now,
        leashReader: {
          getTransaction: hash =>
            Promise.resolve(
              chain.result ?? {
                status: rpc.Api.GetTransactionStatus.NOT_FOUND,
                txHash: hash,
                latestLedger: 531,
                latestLedgerCloseTime: 1001,
                oldestLedger: 1,
                oldestLedgerCloseTime: 200,
              },
            ),
        },
      },
    );
  async function startSeller() {
    const { app } = await newSeller();
    server?.close();
    const local = app.listen(0, "127.0.0.1");
    server = local;
    await new Promise<void>(resolve => local.once("listening", resolve));
    return `http://127.0.0.1:${(local.address() as AddressInfo).port}/api/market/market-data`;
  }
  let url = await startSeller();
  const offer = await fetch(url);
  assert.equal(offer.status, 402);
  const required = decodePaymentRequiredHeader(offer.headers.get("PAYMENT-REQUIRED")!);
  const accepted = required.accepts[0]!;
  assert.equal(accepted.extra.leashSettlement, LEASH_SETTLEMENT);
  const confirmed = receipt(required, {});
  function claim(hash: string, requirement = accepted) {
    return fetch(url, {
      headers: {
        "PAYMENT-SIGNATURE": encodePaymentSignatureHeader({
          x402Version: 2,
          accepted: requirement,
          resource: required.resource,
          payload: { transactionHash: hash },
        }),
      },
    });
  }
  const badToken = {
    ...accepted,
    extra: { ...accepted.extra, leashDeliveryToken: "unrecognized" },
  };
  assert.equal((await claim(confirmed.txHash, badToken)).status, 402);
  assert.equal((await claim(confirmed.txHash)).status, 202);
  chain.result = confirmed;
  now = 1301;
  url = await startSeller();
  const paid = await claim(confirmed.txHash);
  assert.equal(paid.status, 200);
  assert.ok(paid.headers.get("PAYMENT-RESPONSE"));
  assert.equal(((await paid.json()) as { settlement: { ledger: number } }).settlement.ledger, 531);
  assert.equal((await claim(confirmed.txHash)).status, 200);
  assert.equal((await claim("a".repeat(64))).status, 402);
});
