import { createHash } from "node:crypto";
import {
  Address,
  FeeBumpTransaction,
  Networks,
  TransactionBuilder,
  nativeToScVal,
  rpc,
  scValToNative,
  xdr,
} from "@stellar/stellar-sdk";
import type { PaymentRequired, SettleResponse } from "@x402/core/types";
import { challengeFields } from "./challenge";

export const LEASH_SETTLEMENT = "soroban-receipt-v1";

export type LeashSettlement =
  | { status: "confirmed"; settlement: SettleResponse; ledger: number }
  | { status: "pending" | "invalid" };

export interface LeashSettlementReader {
  getTransaction(hash: string): Promise<rpc.Api.GetTransactionResponse>;
}

export async function createLeashSettlementReader(url: string): Promise<LeashSettlementReader> {
  const server = new rpc.Server(url, { timeout: 15_000 });
  const network = await server.getNetwork();
  if (network.passphrase !== String(Networks.TESTNET))
    throw new Error("Leash settlement requires Testnet");
  return server;
}

export function challengeScVal(required: PaymentRequired): xdr.ScVal {
  const { payTo, ...fields } = challengeFields(required);
  const values: Record<string, xdr.ScVal> = {
    network: nativeToScVal(fields.network, { type: "string" }),
    scheme: nativeToScVal(fields.scheme, { type: "string" }),
    asset: nativeToScVal(fields.asset, { type: "string" }),
    amount: nativeToScVal(fields.amount, { type: "string" }),
    pay_to: nativeToScVal(payTo, { type: "string" }),
    resource: nativeToScVal(fields.resource, { type: "string" }),
    identifier: nativeToScVal(fields.identifier, { type: "string" }),
    expiration: nativeToScVal(BigInt(fields.expiration), { type: "u64" }),
  };
  return xdr.ScVal.scvMap(
    Object.entries(values)
      .sort(([a], [b]) => (a < b ? -1 : 1))
      .map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })),
  );
}

function transactionEvents(result: rpc.Api.GetSuccessfulTransactionResponse): xdr.ContractEvent[] {
  const meta = result.resultMetaXdr;
  if (meta.type === "v4") return meta.value.operations.flatMap(operation => operation.events);
  if (meta.type === "v3") return meta.value.sorobanMeta?.events ?? [];
  return [];
}

function isPaymentEvent(
  event: xdr.ContractEvent,
  account: string,
  challenge: ReturnType<typeof challengeFields>,
  payer: string,
): boolean {
  if (
    event.type.name !== "contract" ||
    !event.contractId ||
    Address.contract(event.contractId.value).toString() !== account
  )
    return false;
  const { topics, data } = event.body.value;
  const requestId = createHash("sha256").update(challenge.identifier).digest();
  if (
    topics.length !== 3 ||
    topics[0]?.type !== "scvSymbol" ||
    scValToNative(topics[0]) !== "payment_executed" ||
    topics[1]?.type !== "scvBytes" ||
    !Buffer.from(scValToNative(topics[1]) as Uint8Array).equals(requestId) ||
    topics[2]?.type !== "scvAddress" ||
    scValToNative(topics[2]) !== payer ||
    data.type !== "scvMap"
  )
    return false;
  const fields = scValToNative(data) as Record<string, unknown>;
  return (
    fields.recipient === challenge.payTo &&
    fields.asset === challenge.asset &&
    fields.amount === BigInt(challenge.amount)
  );
}

export async function verifyLeashSettlement(
  reader: LeashSettlementReader,
  account: string,
  hash: string,
  required: PaymentRequired,
): Promise<LeashSettlement> {
  const result = await reader.getTransaction(hash);
  if (result.status === rpc.Api.GetTransactionStatus.NOT_FOUND) return { status: "pending" };
  const challenge = challengeFields(required);
  const closedAt =
    result.status === rpc.Api.GetTransactionStatus.SUCCESS ? Number(result.createdAt) : 0;
  if (
    result.status !== rpc.Api.GetTransactionStatus.SUCCESS ||
    result.txHash !== hash ||
    !Number.isSafeInteger(closedAt) ||
    closedAt <= 0 ||
    closedAt >= challenge.expiration ||
    !Number.isSafeInteger(result.ledger) ||
    result.ledger <= 0
  )
    return { status: "invalid" };

  const envelope = TransactionBuilder.fromXDR(result.envelopeXdr.toXdr("base64"), Networks.TESTNET);
  if (Buffer.from(envelope.hash()).toString("hex") !== hash) return { status: "invalid" };
  const transaction = envelope instanceof FeeBumpTransaction ? envelope.innerTransaction : envelope;
  const operation = transaction.operations[0];
  if (transaction.operations.length !== 1 || operation?.type !== "invokeHostFunction") {
    return { status: "invalid" };
  }
  const host = operation.func;
  if (host.type !== "hostFunctionTypeInvokeContract") return { status: "invalid" };
  const invocation = host.value;
  if (
    Address.fromScAddress(invocation.contractAddress).toString() !== account ||
    invocation.functionName.toString() !== "execute_payment" ||
    invocation.args.length !== 4 ||
    invocation.args[1]?.toXdr("base64") !== challengeScVal(required).toXdr("base64") ||
    invocation.args[0]?.type !== "scvMap"
  )
    return { status: "invalid" };
  const { agent } = scValToNative(invocation.args[0]) as Record<string, unknown>;
  if (typeof agent !== "string") return { status: "invalid" };
  const matched = transactionEvents(result).filter(event =>
    isPaymentEvent(event, account, challenge, agent),
  );
  if (matched.length !== 1) return { status: "invalid" };
  return {
    status: "confirmed",
    ledger: result.ledger,
    settlement: { success: true, transaction: hash, network: "stellar:testnet", payer: account },
  };
}
