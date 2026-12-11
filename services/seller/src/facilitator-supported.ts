import { config as loadEnv } from "dotenv";

loadEnv({ quiet: true });
const base = process.env.X402_FACILITATOR_URL ?? "https://x402.org/facilitator";
const url = new URL(`${base.replace(/\/$/, "")}/supported`);
const response = await fetch(url, { signal: AbortSignal.timeout(15_000) });
if (!response.ok) throw new Error(`facilitator /supported returned HTTP ${response.status}`);
const body = (await response.json()) as {
  kinds?: Array<Record<string, unknown>>;
  signers?: Record<string, unknown>;
};
const stellar = (body.kinds ?? []).filter(kind => kind.network === "stellar:testnet");
console.log(
  JSON.stringify(
    { facilitator: base, stellarTestnet: stellar, stellarSigners: body.signers?.["stellar:*"] },
    null,
    2,
  ),
);
if (!stellar.some(kind => kind.x402Version === 2 && kind.scheme === "exact")) {
  throw new Error("facilitator does not advertise x402 v2 exact on stellar:testnet");
}
