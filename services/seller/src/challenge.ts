import { createHash } from "node:crypto";
import type { PaymentPayload, PaymentRequired, PaymentRequirements } from "@x402/core/types";

export const CHALLENGE_ID_KEY = "leashChallengeId";
export const CHALLENGE_EXPIRATION_KEY = "leashExpiresAt";
export const CHALLENGE_HASH_KEY = "leashChallengeHash";
export const CHALLENGE_DOMAIN = "leash:x402-challenge:v1";

export class ChallengeValidationError extends Error {
  constructor(readonly reason: string) {
    super(reason);
    this.name = "ChallengeValidationError";
  }
}

/** RFC 8785-style deterministic JSON for the primitive values used here. */
export function canonicalJson(value: unknown): string {
  if (value === null || typeof value === "boolean" || typeof value === "string") {
    return JSON.stringify(value);
  }
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new TypeError("non-finite number");
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(",")}]`;
  if (typeof value === "object" && value !== undefined) {
    const record = value as Record<string, unknown>;
    return `{${Object.keys(record)
      .sort()
      .map(key => `${JSON.stringify(key)}:${canonicalJson(record[key])}`)
      .join(",")}}`;
  }
  throw new TypeError("unsupported canonical JSON value");
}

export function challengeFields(paymentRequired: PaymentRequired) {
  if (paymentRequired.accepts.length !== 1) {
    throw new ChallengeValidationError("challenge_must_have_exactly_one_requirement");
  }
  const requirement = paymentRequired.accepts[0]!;
  const identifier = requirement.extra[CHALLENGE_ID_KEY];
  const expiration = requirement.extra[CHALLENGE_EXPIRATION_KEY];
  if (typeof identifier !== "string" || identifier.length === 0) {
    throw new ChallengeValidationError("missing_challenge_identifier");
  }
  if (typeof expiration !== "number" || !Number.isSafeInteger(expiration)) {
    throw new ChallengeValidationError("invalid_challenge_expiration");
  }
  return {
    network: requirement.network,
    scheme: requirement.scheme,
    asset: requirement.asset,
    amount: requirement.amount,
    payTo: requirement.payTo,
    resource: paymentRequired.resource.url,
    identifier,
    expiration,
  };
}

export function x402ChallengeHash(paymentRequired: PaymentRequired): string {
  const canonical = canonicalJson(challengeFields(paymentRequired));
  return createHash("sha256")
    .update(CHALLENGE_DOMAIN)
    .update("\0")
    .update(canonical, "utf8")
    .digest("hex");
}

export function sealChallenge(paymentRequired: PaymentRequired): PaymentRequired {
  const hash = x402ChallengeHash(paymentRequired);
  paymentRequired.accepts[0]!.extra[CHALLENGE_HASH_KEY] = hash;
  return paymentRequired;
}

export function challengeIdentifier(requirements: PaymentRequirements): string {
  const identifier = requirements.extra[CHALLENGE_ID_KEY];
  if (typeof identifier !== "string" || identifier.length === 0) {
    throw new ChallengeValidationError("missing_challenge_identifier");
  }
  return identifier;
}

export function assertChallengeMatchesPayment(
  paymentRequired: PaymentRequired,
  paymentPayload: PaymentPayload,
  nowSeconds: number,
): void {
  const fields = challengeFields(paymentRequired);
  if (!Number.isSafeInteger(nowSeconds) || nowSeconds >= fields.expiration) {
    throw new ChallengeValidationError("challenge_expired");
  }
  const sealedHash = paymentRequired.accepts[0]!.extra[CHALLENGE_HASH_KEY];
  if (sealedHash !== x402ChallengeHash(paymentRequired)) {
    throw new ChallengeValidationError("incorrect_challenge_hash");
  }
  if (paymentPayload.x402Version !== paymentRequired.x402Version) {
    throw new ChallengeValidationError("x402_version_mismatch");
  }
  if (
    paymentPayload.resource !== undefined &&
    canonicalJson(paymentPayload.resource) !== canonicalJson(paymentRequired.resource)
  ) {
    throw new ChallengeValidationError("resource_mismatch");
  }

  // Recompute over the client-selected requirement, not merely its claimed hash.
  const candidate: PaymentRequired = {
    ...paymentRequired,
    accepts: [paymentPayload.accepted],
  };
  if (x402ChallengeHash(candidate) !== sealedHash) {
    throw new ChallengeValidationError("payment_challenge_mismatch");
  }

  // The hash covers the eight consensus fields above. This exact comparison also
  // prevents changes to timeout and facilitator metadata outside that hash schema.
  if (canonicalJson(paymentPayload.accepted) !== canonicalJson(paymentRequired.accepts[0])) {
    throw new ChallengeValidationError("payment_requirements_mismatch");
  }
}
