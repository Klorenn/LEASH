import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { StrKey } from "@stellar/stellar-sdk";
import type { PaymentPayload, PaymentRequired } from "@x402/core/types";
import {
  CHALLENGE_HASH_KEY,
  assertChallengeMatchesPayment,
  canonicalJson,
  challengeFields,
  sealChallenge,
  x402ChallengeHash,
} from "../src/challenge";

const recipient = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 1));
const otherRecipient = StrKey.encodeEd25519PublicKey(Buffer.alloc(32, 2));

export function challengeFixture(): PaymentRequired {
  return sealChallenge({
    x402Version: 2,
    resource: {
      url: "http://localhost:4021/api/market/market-data",
      description: "test resource",
      mimeType: "application/json",
    },
    accepts: [
      {
        scheme: "exact",
        network: "stellar:testnet",
        asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA",
        amount: "10000",
        payTo: recipient,
        maxTimeoutSeconds: 300,
        extra: {
          areFeesSponsored: true,
          leashChallengeId: "01900000-0000-7000-8000-000000000001",
          leashExpiresAt: 2_000_000_000,
        },
      },
    ],
  });
}

function payloadFor(required: PaymentRequired): PaymentPayload {
  return {
    x402Version: 2,
    resource: required.resource,
    accepted: required.accepts[0]!,
    payload: { transaction: "not-a-real-transaction" },
  };
}

describe("deterministic x402 challenge hash", () => {
  it("matches the shared Rust/TypeScript vector", () => {
    const vector = JSON.parse(
      readFileSync(new URL("../../../fixtures/x402-challenge-v1.json", import.meta.url), "utf8"),
    ) as { challenge: ReturnType<typeof challengeFields>; sha256: string };
    const challenge = vector.challenge;
    const required: PaymentRequired = {
      x402Version: 2,
      resource: { url: challenge.resource },
      accepts: [
        {
          network: challenge.network,
          scheme: challenge.scheme,
          asset: challenge.asset,
          amount: challenge.amount,
          payTo: challenge.payTo,
          maxTimeoutSeconds: 300,
          extra: {
            leashChallengeId: challenge.identifier,
            leashExpiresAt: challenge.expiration,
          },
        },
      ],
    };
    assert.equal(x402ChallengeHash(required), vector.sha256);
  });

  it("is stable across object key insertion order", () => {
    const fields = challengeFields(challengeFixture());
    const reversed = Object.fromEntries(Object.entries(fields).reverse());
    assert.equal(canonicalJson(fields), canonicalJson(reversed));
    assert.equal(x402ChallengeHash(challengeFixture()), x402ChallengeHash(challengeFixture()));
    assert.match(x402ChallengeHash(challengeFixture()), /^[0-9a-f]{64}$/);
  });

  const mutations: Array<[string, (required: PaymentRequired) => void]> = [
    ["network", value => void (value.accepts[0]!.network = "stellar:pubnet")],
    ["scheme", value => void (value.accepts[0]!.scheme = "upto")],
    ["asset", value => void (value.accepts[0]!.asset = "CCHANGED")],
    ["amount", value => void (value.accepts[0]!.amount = "10001")],
    ["payTo", value => void (value.accepts[0]!.payTo = otherRecipient)],
    ["resource", value => void (value.resource.url = "http://localhost:4021/other")],
    ["identifier", value => void (value.accepts[0]!.extra.leashChallengeId = "another-challenge")],
    ["expiration", value => void (value.accepts[0]!.extra.leashExpiresAt = 2_000_000_001)],
  ];

  for (const [field, mutate] of mutations) {
    it(`changes when ${field} is mutated and rejects the payment`, () => {
      const original = challengeFixture();
      const expectedHash = x402ChallengeHash(original);
      const mutated = structuredClone(original);
      mutate(mutated);
      assert.notEqual(x402ChallengeHash(mutated), expectedHash);
      const payload = payloadFor(original);
      payload.accepted = mutated.accepts[0]!;
      if (field === "resource") payload.resource = mutated.resource;
      assert.throws(() => assertChallengeMatchesPayment(original, payload, 1_999_999_000));
    });
  }

  it("rejects an expired challenge at its exact expiration", () => {
    assert.throws(
      () =>
        assertChallengeMatchesPayment(
          challengeFixture(),
          payloadFor(challengeFixture()),
          2_000_000_000,
        ),
      /challenge_expired/,
    );
  });

  it("rejects a different valid challenge", () => {
    const original = challengeFixture();
    const other = challengeFixture();
    other.accepts[0]!.extra.leashChallengeId = "another-challenge";
    sealChallenge(other);
    assert.throws(
      () => assertChallengeMatchesPayment(original, payloadFor(other), 1_999_999_000),
      /resource_mismatch|payment_challenge_mismatch/,
    );
  });

  it("rejects an incorrect committed hash", () => {
    const required = challengeFixture();
    required.accepts[0]!.extra[CHALLENGE_HASH_KEY] = "00".repeat(32);
    assert.throws(
      () => assertChallengeMatchesPayment(required, payloadFor(required), 1_999_999_000),
      /incorrect_challenge_hash/,
    );
  });

  it("rejects timeout changes outside the eight-field hash", () => {
    const required = challengeFixture();
    const payload = payloadFor(required);
    payload.accepted = { ...payload.accepted, maxTimeoutSeconds: 301 };
    assert.throws(
      () => assertChallengeMatchesPayment(required, payload, 1_999_999_000),
      /payment_requirements_mismatch/,
    );
  });
});
