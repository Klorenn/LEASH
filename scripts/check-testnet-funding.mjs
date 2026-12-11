import { loadEnvFile } from 'node:process';
import { Horizon, Keypair, rpc } from '../services/seller/node_modules/@stellar/stellar-sdk/lib/esm/index.js';

loadEnvFile(new URL('../services/seller/.env', import.meta.url));
const issuer = process.env.USDC_ISSUER || 'GBBD47IF6LWK7P7MDEVSCWR7DPUWV3NY3DTQEVFL4NAT4AQH3ZLLFLA5';
const horizon = new Horizon.Server(process.env.STELLAR_HORIZON_URL || 'https://horizon-testnet.stellar.org');
const server = new rpc.Server(process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org');

for (const variable of ['STELLAR_PRIVATE_KEY', 'RECIPIENT_SECRET_KEY']) {
  const address = Keypair.fromSecret(process.env[variable]).publicKey();
  const balance = await horizon.loadAccount(address);
  console.log(JSON.stringify({
    account: variable === 'STELLAR_PRIVATE_KEY' ? 'payer' : 'recipient',
    address,
    usdc: balance.balances.find(line => line.asset_code === 'USDC' && line.asset_issuer === issuer)?.balance ?? null,
    xlm: balance.balances.find(line => line.asset_type === 'native')?.balance ?? null,
  }));
}
const ledger = await server.getLatestLedger();
console.log(JSON.stringify({ sequence: ledger.sequence, closeTime: ledger.closeTime, protocol: ledger.protocolVersion }));
