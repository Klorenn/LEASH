import express, { type Express, type Response } from "express";
import { createHmac, randomUUID, timingSafeEqual } from "node:crypto";
import {
  decodePaymentSignatureHeader,
  encodePaymentRequiredHeader,
  encodePaymentResponseHeader,
} from "@x402/core/http";
import {
  HTTPFacilitatorClient,
  x402ResourceServer,
  type FacilitatorClient,
} from "@x402/core/server";
import type {
  PaymentPayload,
  PaymentRequired,
  PaymentRequirements,
  SettleResponse,
} from "@x402/core/types";
import { ExactStellarScheme } from "@x402/stellar/exact/server";
import { prepareNoirPayment, submitPreparedNoirPayment } from "./buyer-leash";
import type { SellerConfig } from "./config";
import {
  CHALLENGE_HASH_KEY,
  ChallengeValidationError,
  assertChallengeMatchesPayment,
  canonicalJson,
  challengeFields,
  challengeIdentifier,
  sealChallenge,
} from "./challenge";
import {
  type LeashSettlementReader,
  LEASH_SETTLEMENT,
  createLeashSettlementReader,
  verifyLeashSettlement,
} from "./leash-settlement";

const RECEIPT_RETRY_SECONDS = 3600;

interface StoredChallenge {
  required: PaymentRequired;
  state: "issued" | "processing" | "settled" | "rejected";
}

export interface SellerDependencies {
  facilitator?: FacilitatorClient;
  nowSeconds?: () => number;
  newIdentifier?: () => string;
  leashReader?: LeashSettlementReader;
}

export interface Seller {
  app: Express;
  resourceServer?: x402ResourceServer;
}

export async function createSeller(
  config: SellerConfig,
  dependencies: SellerDependencies = {},
): Promise<Seller> {
  const leash = config.leash;
  const leashReader = leash
    ? (dependencies.leashReader ?? (await createLeashSettlementReader(leash.rpcUrl)))
    : undefined;
  const resourceServer = leash
    ? undefined
    : new x402ResourceServer(
        dependencies.facilitator ?? new HTTPFacilitatorClient({ url: config.facilitatorUrl }),
      ).register(config.network, new ExactStellarScheme());
  await resourceServer?.initialize();

  const nowSeconds = dependencies.nowSeconds ?? (() => Math.floor(Date.now() / 1000));
  const newIdentifier = dependencies.newIdentifier ?? randomUUID;
  const challenges = new Map<string, StoredChallenge>();

  async function buildChallenge(error?: string): Promise<PaymentRequired> {
    const now = nowSeconds();
    if (resourceServer) {
      for (const [id, challenge] of challenges) {
        const expiration = challenge.required.accepts[0]!.extra.leashExpiresAt;
        if (challenge.state !== "processing" && typeof expiration === "number" && expiration <= now)
          challenges.delete(id);
      }
      if (challenges.size >= 1000) {
        const oldest = challenges.keys().next().value;
        if (oldest !== undefined) challenges.delete(oldest);
      }
    }

    const identifier = newIdentifier();
    const expiration = now + config.maxTimeoutSeconds;
    const resource = {
      url: config.resourceUrl,
      description: leash ? "Leash market data" : "Leash Spike B market data",
      mimeType: "application/json",
    };
    const extra = {
      leashChallengeId: identifier,
      leashExpiresAt: expiration,
    };
    let required: PaymentRequired;
    if (resourceServer) {
      const [baseRequirement] = await resourceServer.buildPaymentRequirementsFromOptions(
        [
          {
            scheme: "exact",
            network: config.network,
            payTo: config.recipient,
            price: { amount: config.amountAtomic, asset: config.asset },
            maxTimeoutSeconds: config.maxTimeoutSeconds,
            extra,
          },
        ],
        {},
      );
      if (!baseRequirement) throw new Error("failed to build payment requirement");
      required = await resourceServer.createPaymentRequiredResponse(
        [baseRequirement],
        resource,
        error,
      );
    } else {
      required = {
        x402Version: 2,
        ...(error ? { error } : {}),
        resource,
        accepts: [
          {
            scheme: "exact",
            network: config.network,
            payTo: config.recipient,
            asset: config.asset,
            amount: config.amountAtomic,
            maxTimeoutSeconds: config.maxTimeoutSeconds,
            extra: {
              ...extra,
              leashSettlement: LEASH_SETTLEMENT,
              leashAccount: leash!.account,
            },
          },
        ],
      };
    }
    const paymentRequired = sealChallenge(required);
    if (leash) {
      paymentRequired.accepts[0]!.extra.leashDeliveryToken = deliveryToken(
        paymentRequired,
        leash.deliveryKey,
      ).toString("hex");
    } else {
      challenges.set(identifier, { required: paymentRequired, state: "issued" });
    }
    return paymentRequired;
  }

  async function issueChallenge(res: Response, error?: string): Promise<void> {
    const paymentRequired = await buildChallenge(error);
    const hash = paymentRequired.accepts[0]!.extra[CHALLENGE_HASH_KEY];
    res
      .status(402)
      .setHeader("PAYMENT-REQUIRED", encodePaymentRequiredHeader(paymentRequired))
      .setHeader("Cache-Control", "no-store, private")
      .json({ ...paymentRequired, x402ChallengeHash: hash });
  }

  const app = express();
  app.disable("x-powered-by");
  const prepareAttempts = new Map<string, number>();
  const preparedPayments = new Map<string, number>();
  let proving = false;
  app.options("/api/leash/prepare", (req, res) => {
    if (req.header("origin") !== "https://klorenn.github.io") {
      res.sendStatus(403);
      return;
    }
    res
      .setHeader("Access-Control-Allow-Origin", "https://klorenn.github.io")
      .setHeader("Access-Control-Allow-Methods", "POST, OPTIONS")
      .setHeader("Access-Control-Allow-Headers", "Content-Type")
      .setHeader("Vary", "Origin")
      .sendStatus(204);
  });
  app.post("/api/leash/prepare", express.json({ limit: "1kb" }), async (req, res) => {
    if (req.header("origin") !== "https://klorenn.github.io") {
      res.status(403).json({ error: "Dashboard origin is not allowed" });
      return;
    }
    res
      .setHeader("Access-Control-Allow-Origin", "https://klorenn.github.io")
      .setHeader("Vary", "Origin")
      .setHeader("Cache-Control", "no-store");
    const body: unknown = req.body;
    const agent =
      body && typeof body === "object" && "agent" in body
        ? (body as { agent?: unknown }).agent
        : undefined;
    if (typeof agent !== "string") {
      res.status(400).json({ error: "Agent address is required" });
      return;
    }
    const now = Date.now();
    const lastAttempt = prepareAttempts.get(req.ip ?? "unknown") ?? 0;
    if (now - lastAttempt < 30_000) {
      res.status(429).json({ error: "Wait before requesting another proof" });
      return;
    }
    if (proving) {
      res.status(503).json({ error: "A proof is already being prepared. Retry shortly" });
      return;
    }
    prepareAttempts.set(req.ip ?? "unknown", now);
    proving = true;
    try {
      const challenge = await buildChallenge();
      const prepared = await prepareNoirPayment(agent, challenge);
      for (const [hash, expiry] of preparedPayments) {
        if (expiry <= nowSeconds()) preparedPayments.delete(hash);
      }
      if (preparedPayments.size >= 64) {
        const oldest = preparedPayments.keys().next().value;
        if (oldest) preparedPayments.delete(oldest);
      }
      preparedPayments.set(prepared.hash, prepared.expiresAt);
      res.status(200).json(prepared);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to prepare Leash payment";
      res.status(400).json({ error: message });
    } finally {
      proving = false;
      if (prepareAttempts.size > 2048) {
        for (const [key, attempted] of prepareAttempts) {
          if (now - attempted > 60_000) prepareAttempts.delete(key);
        }
      }
    }
  });
  app.options("/api/leash/submit", (req, res) => {
    if (req.header("origin") !== "https://klorenn.github.io") {
      res.sendStatus(403);
      return;
    }
    res
      .setHeader("Access-Control-Allow-Origin", "https://klorenn.github.io")
      .setHeader("Access-Control-Allow-Methods", "POST, OPTIONS")
      .setHeader("Access-Control-Allow-Headers", "Content-Type")
      .setHeader("Vary", "Origin")
      .sendStatus(204);
  });
  app.post("/api/leash/submit", express.json({ limit: "32kb" }), async (req, res) => {
    if (req.header("origin") !== "https://klorenn.github.io") {
      res.status(403).json({ error: "Dashboard origin is not allowed" });
      return;
    }
    res
      .setHeader("Access-Control-Allow-Origin", "https://klorenn.github.io")
      .setHeader("Vary", "Origin")
      .setHeader("Cache-Control", "no-store");
    const body: unknown = req.body;
    const signedXdr =
      body && typeof body === "object" && "signedXdr" in body
        ? (body as { signedXdr?: unknown }).signedXdr
        : undefined;
    if (typeof signedXdr !== "string") {
      res.status(400).json({ error: "Signed transaction is required" });
      return;
    }
    try {
      const submitted = await submitPreparedNoirPayment(signedXdr, hash =>
        preparedPayments.has(hash),
      );
      preparedPayments.delete(submitted.hash);
      res.status(200).json(submitted);
    } catch (error) {
      const message = error instanceof Error ? error.message : "Unable to submit Leash payment";
      res.status(400).json({ error: message });
    }
  });
  app.options("/api/leash/deliver", (req, res) => {
    if (req.header("origin") !== "https://klorenn.github.io") {
      res.sendStatus(403);
      return;
    }
    res
      .setHeader("Access-Control-Allow-Origin", "https://klorenn.github.io")
      .setHeader("Access-Control-Allow-Methods", "POST, OPTIONS")
      .setHeader("Access-Control-Allow-Headers", "Content-Type")
      .setHeader("Vary", "Origin")
      .sendStatus(204);
  });
  app.post("/api/leash/deliver", express.json({ limit: "16kb" }), async (req, res) => {
    if (req.header("origin") !== "https://klorenn.github.io") {
      res.status(403).json({ error: "Dashboard origin is not allowed" });
      return;
    }
    res
      .setHeader("Access-Control-Allow-Origin", "https://klorenn.github.io")
      .setHeader("Vary", "Origin")
      .setHeader("Cache-Control", "no-store");
    if (!leash || !leashReader) {
      res.status(503).json({ error: "Leash receipt verification is unavailable" });
      return;
    }
    const body: unknown = req.body;
    const hash =
      body && typeof body === "object" && "hash" in body
        ? (body as { hash?: unknown }).hash
        : undefined;
    const required =
      body && typeof body === "object" && "paymentRequired" in body
        ? (body as { paymentRequired?: unknown }).paymentRequired
        : undefined;
    if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) {
      res.status(400).json({ error: "Valid transaction hash is required" });
      return;
    }
    try {
      const offer = required as PaymentRequired;
      const payment: PaymentPayload = {
        x402Version: offer.x402Version,
        resource: offer.resource,
        accepted: offer.accepts[0]!,
        payload: { transactionHash: hash },
      };
      const authenticated = authenticatedOffer(
        payment,
        leash.account,
        config.resourceUrl,
        leash.deliveryKey,
        nowSeconds(),
      );
      const receipt = await verifyLeashSettlement(leashReader, leash.account, hash, authenticated);
      if (receipt.status === "pending") {
        res.status(202).setHeader("Retry-After", "3").json({ error: "transaction_not_confirmed" });
        return;
      }
      if (receipt.status !== "confirmed") {
        res.status(402).json({ error: "invalid_leash_settlement" });
        return;
      }
      sendPaidResource(res, authenticated.accepts[0]!, receipt.settlement, receipt.ledger);
    } catch {
      res.status(402).json({ error: "invalid_or_expired_payment_receipt" });
    }
  });
  app.get("/health", (_req, res) => {
    res.json({
      status: "ok",
      network: config.network,
      x402Version: 2,
      settlement: leash ? LEASH_SETTLEMENT : "facilitator",
    });
  });
  app.get("/api/market/market-data", async (req, res) => {
    const paymentHeader = req.header("PAYMENT-SIGNATURE") ?? req.header("X-PAYMENT");
    if (!paymentHeader) {
      await issueChallenge(res);
      return;
    }

    let payload: PaymentPayload;
    try {
      payload = decodePaymentSignatureHeader(paymentHeader);
    } catch {
      await issueChallenge(res, "invalid_or_expired_payment_challenge");
      return;
    }

    if (leash && leashReader) {
      let required: PaymentRequired;
      try {
        required = authenticatedOffer(
          payload,
          leash.account,
          config.resourceUrl,
          leash.deliveryKey,
          nowSeconds(),
        );
      } catch {
        await issueChallenge(res, "invalid_or_expired_payment_challenge");
        return;
      }

      const hash = payload.payload?.transactionHash;
      if (typeof hash !== "string" || !/^[a-f0-9]{64}$/.test(hash)) {
        res.status(402).json({ error: "invalid_leash_transaction_hash" });
        return;
      }
      try {
        const receipt = await verifyLeashSettlement(leashReader, leash.account, hash, required);
        if (receipt.status === "confirmed") {
          sendPaidResource(res, required.accepts[0]!, receipt.settlement, receipt.ledger);
        } else if (receipt.status === "pending") {
          res
            .status(202)
            .setHeader("Retry-After", "3")
            .json({ error: "transaction_not_confirmed" });
        } else {
          res.status(402).json({ error: "invalid_leash_settlement" });
        }
      } catch {
        res.status(502).json({ error: "stellar_rpc_unavailable" });
      }
      return;
    }

    let activeChallenge: StoredChallenge;
    try {
      const stored = challenges.get(challengeIdentifier(payload.accepted));
      if (!stored) throw new ChallengeValidationError("unknown_challenge");
      if (stored.state !== "issued") throw new ChallengeValidationError("challenge_already_used");
      assertChallengeMatchesPayment(stored.required, payload, nowSeconds());
      activeChallenge = stored;
    } catch {
      await issueChallenge(res, "invalid_or_expired_payment_challenge");
      return;
    }

    const activeRequirement = activeChallenge.required.accepts[0]!;
    if (!resourceServer) throw new Error("missing payment settlement backend");
    activeChallenge.state = "processing";
    try {
      const verification = await resourceServer.verifyPayment(payload, activeRequirement);
      if (!verification.isValid) {
        activeChallenge.state = "rejected";
        await issueChallenge(res, "payment_verification_failed");
        return;
      }

      const settlement = await resourceServer.settlePayment(payload, activeRequirement);
      if (
        !settlement.success ||
        settlement.transaction.length === 0 ||
        settlement.network !== config.network
      ) {
        activeChallenge.state = "rejected";
        sendFailedSettlement(res, settlement);
        return;
      }

      activeChallenge.state = "settled";
      sendPaidResource(res, activeRequirement, settlement);
    } catch {
      activeChallenge.state = "rejected";
      res.status(502).json({ error: "facilitator_unavailable" });
    }
  });

  return { app, ...(resourceServer ? { resourceServer } : {}) };
}

// Only the buyer receives this bearer token. Public Soroban arguments include the
// eight challenge fields but cannot be used to reconstruct an authenticated offer.
function deliveryToken(required: PaymentRequired, key: Buffer): Buffer {
  const requirement = required.accepts[0]!;
  const { leashDeliveryToken: omitted, ...extra } = requirement.extra;
  void omitted;
  return createHmac("sha256", key)
    .update("leash:seller-delivery:v1\0")
    .update(
      canonicalJson({
        version: required.x402Version,
        resource: required.resource,
        requirement: { ...requirement, extra },
      }),
    )
    .digest();
}

function authenticatedOffer(
  payload: PaymentPayload,
  account: string,
  resourceUrl: string,
  key: Buffer,
  now: number,
): PaymentRequired {
  const accepted = payload.accepted;
  const token = accepted?.extra?.leashDeliveryToken;
  if (
    payload.x402Version !== 2 ||
    payload.resource?.url !== resourceUrl ||
    accepted?.extra?.leashAccount !== account ||
    accepted.extra.leashSettlement !== LEASH_SETTLEMENT ||
    typeof token !== "string" ||
    !/^[0-9a-f]{64}$/.test(token)
  )
    throw new ChallengeValidationError("invalid_leash_delivery");
  const required: PaymentRequired = {
    x402Version: 2,
    resource: payload.resource,
    accepts: [accepted],
  };
  if (!timingSafeEqual(Buffer.from(token, "hex"), deliveryToken(required, key))) {
    throw new ChallengeValidationError("invalid_leash_delivery_token");
  }
  const { expiration } = challengeFields(required);
  if (now >= expiration + RECEIPT_RETRY_SECONDS)
    throw new ChallengeValidationError("receipt_window_expired");
  assertChallengeMatchesPayment(required, payload, Math.min(now, expiration - 1));
  return required;
}

function sendFailedSettlement(res: Response, settlement: SettleResponse): void {
  res
    .status(402)
    .setHeader("PAYMENT-RESPONSE", encodePaymentResponseHeader(settlement))
    .json({ error: "settlement_failed" });
}

function sendPaidResource(
  res: Response,
  requirement: PaymentRequirements,
  settlement: SettleResponse,
  ledger?: number,
): void {
  res
    .status(200)
    .setHeader("PAYMENT-RESPONSE", encodePaymentResponseHeader(settlement))
    .setHeader("Cache-Control", "no-store, private")
    .json({
      data: {
        symbol: "XLM/USDC",
        source: ledger === undefined ? "leash-spike-b" : "leash-demo-dataset",
        value: "0.1000000",
      },
      x402ChallengeHash: requirement.extra[CHALLENGE_HASH_KEY],
      settlement: {
        transaction: settlement.transaction,
        network: settlement.network,
        payer: settlement.payer,
        ...(ledger !== undefined ? { ledger } : {}),
      },
    });
}
