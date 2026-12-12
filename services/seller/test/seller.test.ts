import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import type { Server } from "node:http";
import type { AddressInfo } from "node:net";
import { StrKey } from "@stellar/stellar-sdk";
import { decodePaymentRequiredHeader, encodePaymentSignatureHeader } from "@x402/core/http";
import type { FacilitatorClient } from "@x402/core/server";
import type {
  PaymentPayload,
  PaymentRequired,
  SettleResponse,
  SupportedResponse,
} from "@x402/core/types";
import { createSeller } from "../src/seller";
import type { SellerConfig } from "../src/config";
import type { LeashSettlementReader } from "../src/leash-settlement";

const servers = new Set<Server>();
afterEach(() => {
  for (const server of servers) server.close();
  servers.clear();
});

class LocalFacilitatorBoundary implements FacilitatorClient {
  verifyCalls = 0;
  settleCalls = 0;
  verifyValid = true;
  settleSuccess = true;

  getSupported(): Promise<SupportedResponse> {
    return Promise.resolve({
      kinds: [
        {
          x402Version: 2,
          scheme: "exact",
          network: "stellar:testnet" as const,
          extra: { areFeesSponsored: true },
        },
      ],
      extensions: [],
      signers: {},
    });
  }
  verify() {
    this.verifyCalls++;
    return Promise.resolve({ isValid: this.verifyValid, invalidReason: "local_rejection" });
  }
  settle(): Promise<SettleResponse> {
    this.settleCalls++;
    return Promise.resolve({
      success: this.settleSuccess,
      transaction: this.settleSuccess ? "local-double-transaction-id" : "",
      network: "stellar:testnet",
      payer: "local-double-payer",
      ...(this.settleSuccess ? {} : { errorReason: "local_settlement_rejection" }),
    });
  }
}

async function startLocalSeller(nowSeconds = () => 1_000) {
  const facilitator = new LocalFacilitatorBoundary();
  const config: SellerConfig = {
    network: "stellar:testnet",
    facilitatorUrl: "http://facilitator.invalid",
    recipient: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3)),
    asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    amountAtomic: "10000",
    resourceUrl: "http://seller.test/api/market/market-data",
    maxTimeoutSeconds: 300,
    port: 0,
  };
  const { app } = await createSeller(config, {
    facilitator,
    nowSeconds,
    newIdentifier: () => "local-challenge-id",
  });
  const server = app.listen(0);
  servers.add(server);
  await new Promise<void>(resolve => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  return { facilitator, baseUrl: `http://127.0.0.1:${port}` };
}

async function startLeashSeller(reader: LeashSettlementReader) {
  const config: SellerConfig = {
    network: "stellar:testnet",
    facilitatorUrl: "http://facilitator.invalid",
    recipient: StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 3)),
    asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
    amountAtomic: "10000",
    resourceUrl: "http://seller.test/api/market/market-data",
    maxTimeoutSeconds: 300,
    port: 0,
    leash: {
      account: "CCZ3ZF2CVVIZEC25PEVLZPR2W3ENG3VRLMXITFCJ7M5SKSQ5VIMSVG3I",
      rpcUrl: "https://rpc.invalid",
      deliveryKey: Buffer.alloc(32, 7),
    },
  };
  const { app } = await createSeller(config, { leashReader: reader, nowSeconds: () => 1_000 });
  const server = app.listen(0);
  servers.add(server);
  await new Promise<void>(resolve => server.once("listening", resolve));
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

async function getChallenge(baseUrl: string) {
  const response = await fetch(`${baseUrl}/api/market/market-data`);
  assert.equal(response.status, 402);
  const header = response.headers.get("PAYMENT-REQUIRED");
  assert.ok(header);
  const required = decodePaymentRequiredHeader(header);
  const body = (await response.json()) as { x402ChallengeHash?: string };
  assert.equal(body.x402ChallengeHash, required.accepts[0]!.extra.leashChallengeHash);
  return required;
}

function localPayload(required: Awaited<ReturnType<typeof getChallenge>>): PaymentPayload {
  return {
    x402Version: 2,
    resource: required.resource,
    accepted: required.accepts[0]!,
    payload: { transaction: "LOCAL_TEST_DOUBLE_NOT_A_STELLAR_TRANSACTION" },
  };
}

async function sendPayload(baseUrl: string, payload: PaymentPayload) {
  return fetch(`${baseUrl}/api/market/market-data`, {
    headers: { "PAYMENT-SIGNATURE": encodePaymentSignatureHeader(payload) },
  });
}

describe("local seller HTTP integration (facilitator test double; not on-chain settlement)", () => {
  it("returns a real x402 v2 402 with a complete challenge and no paid resource", async () => {
    const { facilitator, baseUrl } = await startLocalSeller();
    const required = await getChallenge(baseUrl);
    const requirement = required.accepts[0]!;
    assert.equal(required.x402Version, 2);
    assert.equal(requirement.network, "stellar:testnet");
    assert.equal(requirement.scheme, "exact");
    assert.equal(requirement.amount, "10000");
    assert.equal(requirement.extra.areFeesSponsored, true);
    assert.equal(requirement.extra.leashExpiresAt, 1300);
    assert.match(String(requirement.extra.leashChallengeHash), /^[0-9a-f]{64}$/);
    assert.equal(facilitator.verifyCalls, 0);
    assert.equal(facilitator.settleCalls, 0);
  });

  it("rejects a malformed payment header before calling the facilitator", async () => {
    const { facilitator, baseUrl } = await startLocalSeller();
    await getChallenge(baseUrl);
    const response = await fetch(`${baseUrl}/api/market/market-data`, {
      headers: { "PAYMENT-SIGNATURE": "not-base64-json" },
    });
    assert.equal(response.status, 402);
    assert.equal(facilitator.verifyCalls, 0);
    assert.equal(facilitator.settleCalls, 0);
  });

  it("rejects a mutated amount before verify or settle", async () => {
    const { facilitator, baseUrl } = await startLocalSeller();
    const payload = localPayload(await getChallenge(baseUrl));
    payload.accepted = { ...payload.accepted, amount: "10001" };
    const response = await sendPayload(baseUrl, payload);
    assert.equal(response.status, 402);
    assert.equal(facilitator.verifyCalls, 0);
    assert.equal(facilitator.settleCalls, 0);
  });

  it("rejects an expired challenge before verify or settle", async () => {
    let now = 1_000;
    const { facilitator, baseUrl } = await startLocalSeller(() => now);
    const required = await getChallenge(baseUrl);
    now = 1_300;
    const response = await sendPayload(baseUrl, localPayload(required));
    assert.equal(response.status, 402);
    assert.equal(facilitator.verifyCalls, 0);
    assert.equal(facilitator.settleCalls, 0);
  });

  it("does not call settle or release data when verification fails", async () => {
    const { facilitator, baseUrl } = await startLocalSeller();
    facilitator.verifyValid = false;
    const response = await sendPayload(baseUrl, localPayload(await getChallenge(baseUrl)));
    assert.equal(response.status, 402);
    assert.equal(facilitator.verifyCalls, 1);
    assert.equal(facilitator.settleCalls, 0);
    const body = (await response.json()) as Record<string, unknown>;
    assert.equal(body.data, undefined);
  });

  it("does not release data when settlement fails", async () => {
    const { facilitator, baseUrl } = await startLocalSeller();
    facilitator.settleSuccess = false;
    const response = await sendPayload(baseUrl, localPayload(await getChallenge(baseUrl)));
    assert.equal(response.status, 402);
    assert.ok(response.headers.get("PAYMENT-RESPONSE"));
    assert.equal(facilitator.settleCalls, 1);
    assert.deepEqual(await response.json(), { error: "settlement_failed" });
  });

  it("releases data only after the local boundary reports valid settlement", async () => {
    const { facilitator, baseUrl } = await startLocalSeller();
    const payload = localPayload(await getChallenge(baseUrl));
    const response = await sendPayload(baseUrl, payload);
    assert.equal(response.status, 200);
    assert.ok(response.headers.get("PAYMENT-RESPONSE"));
    assert.equal(facilitator.verifyCalls, 1);
    assert.equal(facilitator.settleCalls, 1);
    const body = (await response.json()) as {
      data?: unknown;
      settlement: { transaction: string };
    };
    assert.equal(body.settlement.transaction, "local-double-transaction-id");
    assert.ok(body.data);

    const replay = await sendPayload(baseUrl, payload);
    assert.equal(replay.status, 402);
    assert.equal(facilitator.settleCalls, 1);
  });
});

describe("public Leash receipt delivery endpoint", () => {
  it("rejects a changed offer before querying Stellar", async () => {
    let readerCalls = 0;
    const baseUrl = await startLeashSeller({
      getTransaction() {
        readerCalls++;
        return Promise.reject(new Error("Unexpected read for an unauthenticated offer"));
      },
    });
    const required = await getChallenge(baseUrl);
    const changed = structuredClone<PaymentRequired>(required);
    changed.accepts[0]!.amount = "10001";
    const response = await fetch(`${baseUrl}/api/leash/deliver`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Origin: "https://klorenn.github.io" },
      body: JSON.stringify({ hash: "a".repeat(64), paymentRequired: changed }),
    });
    assert.equal(response.status, 402);
    assert.equal(readerCalls, 0);
  });
});
