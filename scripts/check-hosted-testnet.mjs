import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(new URL('../services/seller/package.json', import.meta.url));
const { decodePaymentRequiredHeader } = require('@x402/core/http');
const [origin, account, ...extra] = process.argv.slice(2);
const site = new URL(origin);
if (extra.length || !/^C[A-Z2-7]{55}$/.test(account || '') ||
  (site.protocol !== 'https:' && !(site.protocol === 'http:' && site.hostname === '127.0.0.1'))) {
  throw new Error('Usage: node scripts/check-hosted-testnet.mjs HTTPS_ORIGIN TESTNET_ACCOUNT');
}

async function get(path) {
  return fetch(new URL(path, site), { redirect: 'error', signal: AbortSignal.timeout(30_000) });
}

const [modeResponse, snapshotResponse, challengeResponse] = await Promise.all([
  get('/api/mode'), get('/api/snapshot'), get('/api/market/market-data'),
]);
assert.equal(modeResponse.status, 200, 'Dashboard availability');
const mode = await modeResponse.json();
assert.equal(mode.mode, 'testnet');
assert.equal(mode.ownerWrites, false, 'Public dashboard owner writes');
assert.equal(snapshotResponse.status, 200, 'Live Testnet snapshot');
const snapshot = await snapshotResponse.json();
assert.equal(snapshot.contractId, account);
assert(Number.isSafeInteger(snapshot.ledger) && snapshot.ledger > 0, 'Testnet ledger');
assert.equal(challengeResponse.status, 402, 'x402 offer response');
const header = challengeResponse.headers.get('PAYMENT-REQUIRED');
assert(header, 'x402 Payment-Required header');
const offer = decodePaymentRequiredHeader(header);
assert.equal(offer.resource.url, new URL('/api/market/market-data', site).href, 'Hosted resource URL');
assert(offer.accepts.some(item => item.network === 'stellar:testnet' &&
  item.extra?.leashAccount === account && item.extra?.leashSettlement === 'soroban-receipt-v1'), 'Leash receipt offer');
console.log(JSON.stringify({
  dashboard: site.origin, account, ledger: snapshot.ledger, balanceAtomic: snapshot.balance,
  x402: 'offer confirmed', mode: 'read-only smoke test',
}, null, 2));
