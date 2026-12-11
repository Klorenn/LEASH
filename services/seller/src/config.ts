import { StrKey } from "@stellar/stellar-sdk";
import { USDC_TESTNET_ADDRESS } from "@x402/stellar";
import type { Network } from "@x402/core/types";

export interface SellerConfig {
  network: Network;
  facilitatorUrl: string;
  recipient: string;
  asset: string;
  amountAtomic: string;
  resourceUrl: string;
  maxTimeoutSeconds: number;
  port: number;
  leash?: { account: string; rpcUrl: string; deliveryKey: Buffer };
}

export function loadSellerConfig(env: NodeJS.ProcessEnv = process.env): SellerConfig {
  const network = env.X402_NETWORK ?? "stellar:testnet";
  if (network !== "stellar:testnet") throw new Error("X402_NETWORK must be stellar:testnet");
  const recipient = env.STELLAR_RECIPIENT ?? "";
  if (!StrKey.isValidEd25519PublicKey(recipient)) {
    throw new Error("STELLAR_RECIPIENT must be a valid classic G... public key");
  }
  const amountAtomic = env.X402_AMOUNT_ATOMIC ?? "10000";
  if (!/^[1-9][0-9]*$/.test(amountAtomic)) {
    throw new Error("X402_AMOUNT_ATOMIC must be a positive integer");
  }
  const maxTimeoutSeconds = Number(env.X402_MAX_TIMEOUT_SECONDS ?? "300");
  if (!Number.isSafeInteger(maxTimeoutSeconds) || maxTimeoutSeconds <= 0) {
    throw new Error("X402_MAX_TIMEOUT_SECONDS must be a positive integer");
  }
  const port = Number(env.SELLER_PORT ?? "4021");
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error("SELLER_PORT must be a valid TCP port");
  }
  const leashAccount = env.LEASH_ACCOUNT_CONTRACT_ID;
  if (leashAccount && !StrKey.isValidContract(leashAccount)) {
    throw new Error("LEASH_ACCOUNT_CONTRACT_ID must be a valid C... contract address");
  }
  const deliveryKey = env.LEASH_DELIVERY_KEY ?? "";
  if (leashAccount && !/^[a-fA-F0-9]{64}$/.test(deliveryKey)) {
    throw new Error(
      "LEASH_DELIVERY_KEY must be a stable, random 32-byte hex key for Leash receipt delivery",
    );
  }
  const asset = env.USDC_CONTRACT_ID ?? USDC_TESTNET_ADDRESS;
  if (!StrKey.isValidContract(asset))
    throw new Error("USDC_CONTRACT_ID must be a valid contract address");
  return {
    network,
    facilitatorUrl: env.X402_FACILITATOR_URL ?? "https://x402.org/facilitator",
    recipient,
    asset,
    amountAtomic,
    resourceUrl: env.SELLER_RESOURCE_URL ?? `http://localhost:${port}/api/market/market-data`,
    maxTimeoutSeconds,
    port,
    ...(leashAccount
      ? {
          leash: {
            account: leashAccount,
            rpcUrl: env.STELLAR_RPC_URL ?? "https://soroban-testnet.stellar.org",
            deliveryKey: Buffer.from(deliveryKey, "hex"),
          },
        }
      : {}),
  };
}
