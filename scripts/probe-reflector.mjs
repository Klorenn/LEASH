import { createRequire } from 'node:module';

const require = createRequire(new URL('../services/seller/package.json', import.meta.url));
const { Account, Contract, Networks, StrKey, TransactionBuilder, nativeToScVal, rpc, scValToNative } =
  require('@stellar/stellar-sdk');

const oracleId = process.env.REFLECTOR_CONTRACT_ID ||
  'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63';
const symbol = process.env.REFLECTOR_ASSET_SYMBOL || 'XLM';
// An existing public account can source unsigned simulations. This script has no signer.
const source = process.env.REFLECTOR_SIMULATION_SOURCE ||
  'GBUVCM6XH3ZXP66L6YFF7OVIGXSQ5JB2SLNC45Q2GBFCGDIGVBMZ5HQI';
const rpcUrl = process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org';
const maxAge = BigInt(process.env.REFLECTOR_MAX_AGE_SECONDS || '600');
const maxSkew = BigInt(process.env.REFLECTOR_MAX_CLOCK_SKEW_SECONDS || '5');

if (!StrKey.isValidContract(oracleId) || !StrKey.isValidEd25519PublicKey(source)) {
  throw new Error('Expected a Reflector contract address and a public simulation source address');
}
if (maxAge < 1n || maxAge > 86400n || maxSkew < 0n || maxSkew > 300n) {
  throw new Error('Reflector freshness limits must match the ranges supported by the Leash contract');
}

const server = new rpc.Server(rpcUrl, { timeout: 15_000 });
const network = await server.getNetwork();
if (network.passphrase !== Networks.TESTNET) {
  throw new Error('Reflector probe requires Stellar Testnet');
}

const oracle = new Contract(oracleId);
async function invoke(method, ...args) {
  const transaction = new TransactionBuilder(new Account(source, '0'), {
    fee: '100',
    networkPassphrase: Networks.TESTNET,
  }).addOperation(oracle.call(method, ...args)).setTimeout(30).build();
  const response = await server.simulateTransaction(transaction);
  if (!rpc.Api.isSimulationSuccess(response) || !response.result) {
    throw new Error(`Reflector ${method}: ${response.error || 'missing result'}`);
  }
  return { value: scValToNative(response.result.retval), ledger: response.latestLedger };
}

const asset = [nativeToScVal('Other', { type: 'symbol' }), nativeToScVal(symbol, { type: 'symbol' })];
const results = await Promise.all([
  invoke('base'), invoke('assets'), invoke('decimals'), invoke('resolution'), invoke('version'),
  invoke('lastprice', nativeToScVal(asset)),
]);
const [base, assets, decimals, resolution, version, latest] = results;
if (!assets.value.some(([tag, value]) => tag === 'Other' && value === symbol)) {
  throw new Error(`Reflector does not list Other(${symbol})`);
}
if (!latest.value) {
  throw new Error(`Reflector returned no quote for ${symbol}`);
}
const timestamp = BigInt(latest.value.timestamp);
const price = BigInt(latest.value.price);
const ledgers = await server.getLedgers({ startLedger: latest.ledger, pagination: { limit: 1 } });
const ledger = ledgers.ledgers[0];
if (ledger?.sequence !== latest.ledger) {
  throw new Error(`Could not resolve timestamp for simulation ledger ${latest.ledger}`);
}

const ledgerTimestamp = BigInt(ledger.ledgerCloseTime);
const age = ledgerTimestamp - timestamp;
const quoteStatus = price <= 0n ? 'invalid_price' : age > maxAge ? 'stale' :
  age < -maxSkew ? 'future' : 'fresh';

const evidence = {
  network: 'stellar:testnet',
  oracle: oracleId,
  asset: ['Other', symbol],
  base: base.value,
  version: version.value,
  decimals: decimals.value,
  resolutionSeconds: resolution.value,
  priceAtomic: price.toString(),
  priceTimestamp: timestamp.toString(),
  priceTimeUtc: new Date(Number(timestamp) * 1000).toISOString(),
  ledger: latest.ledger,
  ledgerTimeUtc: new Date(Number(ledgerTimestamp) * 1000).toISOString(),
  ageSeconds: age.toString(),
  maxAgeSeconds: maxAge.toString(),
  maxClockSkewSeconds: maxSkew.toString(),
  quoteStatus,
};
console.log(JSON.stringify(evidence, null, 2));

if (quoteStatus !== 'fresh') {
  process.exitCode = 1;
}
