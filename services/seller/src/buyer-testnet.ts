import { config as loadEnv } from "dotenv";
import { x402Client, wrapFetchWithPayment } from "@x402/fetch";
import { decodePaymentResponseHeader } from "@x402/core/http";
import { createEd25519Signer } from "@x402/stellar";
import { ExactStellarScheme } from "@x402/stellar/exact/client";

loadEnv({ quiet: true });
const network = process.env.X402_NETWORK ?? "stellar:testnet";
if (network !== "stellar:testnet") throw new Error("X402_NETWORK must be stellar:testnet");
const secret = process.env.STELLAR_PRIVATE_KEY;
if (!secret) throw new Error("STELLAR_PRIVATE_KEY is required; run npm run setup:testnet");
const resourceUrl =
  process.env.SELLER_RESOURCE_URL ?? "http://localhost:4021/api/market/market-data";
const signer = createEd25519Signer(secret, network);
const client = new x402Client().register(
  network,
  new ExactStellarScheme(signer, {
    ...(process.env.STELLAR_RPC_URL ? { url: process.env.STELLAR_RPC_URL } : {}),
  }),
);
const paidFetch = wrapFetchWithPayment(fetch, client);

try {
  const response = await paidFetch(resourceUrl);
  console.log(`HTTP ${response.status}`);
  const paymentResponse = response.headers.get("PAYMENT-RESPONSE");
  if (paymentResponse) {
    const settlement = decodePaymentResponseHeader(paymentResponse);
    console.log(
      JSON.stringify({
        success: settlement.success,
        network: settlement.network,
        transaction: settlement.transaction,
        errorReason: settlement.errorReason,
      }),
    );
  }
  const body = (await response.json()) as Record<string, unknown>;
  if (response.ok && body.data) console.log(JSON.stringify(body.data));
  if (!response.ok) {
    console.log(
      "No paid resource delivered. Ensure the payer received Stellar testnet USDC from https://faucet.circle.com/ (manual Captcha).",
    );
  }
} catch (error) {
  const message = error instanceof Error ? error.message : "unknown buyer error";
  console.error(`x402 purchase failed: ${message.replaceAll(secret, "[REDACTED]")}`);
  console.error(
    "Required manual action if USDC is missing: https://faucet.circle.com/ → Stellar testnet → payer G... address → Captcha.",
  );
  process.exitCode = 1;
}
