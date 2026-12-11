import { randomUUID } from 'node:crypto';
import {
  Address, BASE_FEE, Contract, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from '../apps/web/node_modules/@stellar/stellar-sdk/lib/esm/index.js';

const [accountId, source, ...extra] = process.argv.slice(2);
if (extra.length || !StrKey.isValidContract(accountId || '') || !StrKey.isValidEd25519PublicKey(source || '')) {
  throw new Error('Usage: node scripts/simulate-testnet-rejections.mjs ACCOUNT_C_ADDRESS AGENT_G_ADDRESS');
}
const server = new rpc.Server(process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org', { timeout: 15_000 });
const networkPassphrase = Networks.TESTNET;
if ((await server.getNetwork()).passphrase !== networkPassphrase) throw new Error('Expected Stellar Testnet');

const contract = new Contract(accountId);
const simulate = async (method, ...params) => server.simulateTransaction(
  new TransactionBuilder(await server.getAccount(source), { fee: BASE_FEE, networkPassphrase })
    .addOperation(contract.call(method, ...params)).setTimeout(60).build(),
);
async function read(method) {
  const result = await simulate(method);
  if (!rpc.Api.isSimulationSuccess(result) || !result.result) throw new Error('Could not read ' + method);
  return scValToNative(result.result.retval);
}
const [config, policy, ledger] = await Promise.all([read('config'), read('active_policy'), server.getLatestLedger()]);
if (config.agent !== source || config.paused || config.agent_revoked) throw new Error('Expected the active registered agent');

const map = fields => xdr.ScVal.scvMap(Object.entries(fields)
  .sort(([a], [b]) => a < b ? -1 : 1)
  .map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })));
const string = value => nativeToScVal(value, { type: 'string' });
const address = value => new Address(value).toScVal();
const accepted = policy.rules.allowed_recipients[0];
const unapproved = [config.owner, config.agent].find(value => !policy.rules.allowed_recipients.includes(value));
if (!unapproved) throw new Error('Expected a test recipient outside the allowlist');
const expiration = BigInt(ledger.closeTime) + 180n;
const cases = [
  ['unapproved recipient', unapproved, 1n, expiration, 14],
  ['daily limit exceeded', accepted, BigInt(policy.rules.daily_limit) + 1n, expiration, 7],
  ['expired challenge', accepted, 1n, BigInt(ledger.closeTime), 6],
];

for (const [name, recipient, amount, expiry, expected] of cases) {
  const intent = map({
    agent: address(source), recipient: address(recipient), asset: address(config.allowed_asset),
    amount: nativeToScVal(amount, { type: 'i128' }),
    policy_version: nativeToScVal(policy.version, { type: 'u64' }),
    nonce: nativeToScVal(0n, { type: 'u128' }), deadline: nativeToScVal(expiry, { type: 'u64' }),
  });
  const challenge = map({
    network: string('stellar:testnet'), scheme: string('exact'), asset: string(config.allowed_asset),
    amount: string(amount.toString()), pay_to: string(recipient),
    resource: string('https://leash.example/testnet-rejection'), identifier: string(randomUUID()),
    expiration: nativeToScVal(expiry, { type: 'u64' }),
  });
  // Unused in these cases: the account must reject the business rule before verification.
  const result = await simulate('execute_payment', intent, challenge, xdr.ScVal.scvBytes(Buffer.alloc(410)), xdr.ScVal.scvBytes(Buffer.alloc(260)));
  if (!rpc.Api.isSimulationError(result) || !result.error.includes('Error(Contract, #' + expected + ')')) {
    throw new Error('Unexpected simulation result for ' + name + ': ' + result.error);
  }
  console.log(JSON.stringify({ name, contractError: expected, ledger: result.latestLedger, mode: 'simulation' }));
}
