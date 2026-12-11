import { createHash } from 'node:crypto';
import { startDashboard } from '../apps/web/server.mjs';
import { loadSellerConfig } from '../services/seller/src/config.ts';
import { createSeller } from '../services/seller/src/seller.ts';

const url = process.env.RENDER_EXTERNAL_URL;
const secret = process.env.RENDER_LEASH_DELIVERY_SECRET;
if (!url || !secret || !process.env.LEASH_ACCOUNT_CONTRACT_ID || process.env.LEASH_OWNER_WRITES !== '0') {
  throw new Error('Render requires an external URL, delivery secret and a read-only Testnet dashboard');
}
const config = loadSellerConfig({
  ...process.env,
  SELLER_RESOURCE_URL: new URL('/api/market/market-data', url).href,
  LEASH_DELIVERY_KEY: createHash('sha256').update(secret).digest('hex'),
});
const { app } = await createSeller(config);
startDashboard({ market: app, readOnlyOrigin: 'https://klorenn.github.io' });
