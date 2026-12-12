import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { createStellarClient } from './stellar.mjs';

const stellar = createStellarClient();
const ownerWrites = Boolean(stellar) && process.env.LEASH_OWNER_WRITES !== '0';
const host = process.env.HOST || '127.0.0.1';
const port = Number(process.env.PORT ?? 4173);

function sendJson(response, code, value) {
  response.writeHead(code, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
  });
  response.end(JSON.stringify(value, (_, item) => {
    if (typeof item === 'bigint') return item.toString();
    if (item instanceof Uint8Array) return Buffer.from(item).toString('hex');
    if (item?.type === 'Buffer' && Array.isArray(item.data)) return Buffer.from(item.data).toString('hex');
    return item;
  }));
}

async function payload(request, allowedOrigin) {
  if (request.headers['content-type'] !== 'application/json' ||
    (request.headers['sec-fetch-site'] === 'cross-site' && request.headers.origin !== allowedOrigin)) {
    throw new Error('Expected a same-origin JSON request');
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > 32768) throw new Error('Request is too large');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

async function api(request, response, path, readOnlyOrigin) {
  if (request.method === 'GET' && path === '/api/mode') {
    return sendJson(response, 200, { mode: stellar ? 'testnet' : 'example', ownerWrites });
  }
  if (request.method === 'POST' && path.startsWith('/api/owner/') && !ownerWrites) {
    return sendJson(response, 403, { error: 'Owner writes are disabled on this dashboard' });
  }
  if (!stellar) return sendJson(response, 503, { error: 'A Leash Testnet contract is not configured' });
  try {
    if (request.method === 'GET' && path === '/api/snapshot') {
      return sendJson(response, 200, await stellar.snapshot());
    }
    if (request.method === 'GET' && path.startsWith('/api/transaction/')) {
      return sendJson(response, 200, await stellar.transactionStatus(path.slice('/api/transaction/'.length)));
    }
    if (request.method === 'POST' && path === '/api/owner/prepare') {
      return sendJson(response, 200, await stellar.prepare(await payload(request)));
    }
    if (request.method === 'POST' && path === '/api/agent/prepare') {
      return sendJson(response, 200, await stellar.prepareAgentChange(await payload(request, readOnlyOrigin)));
    }
    if (request.method === 'POST' && path === '/api/agent/submit') {
      const { signedXdr } = await payload(request, readOnlyOrigin);
      return sendJson(response, 200, await stellar.submit(signedXdr));
    }
    if (request.method === 'POST' && path === '/api/owner/submit') {
      const { signedXdr } = await payload(request);
      return sendJson(response, 200, await stellar.submit(signedXdr));
    }
    return sendJson(response, 404, { error: 'Unknown API route' });
  } catch {
    const message = path === '/api/snapshot'
      ? 'Could not read the configured Leash contract on Stellar Testnet'
      : path.startsWith('/api/agent/')
        ? 'Could not prepare or submit the owner-authorized agent change. Check that Freighter is on the owner account and Testnet.'
      : 'Stellar operation failed. Check the connected owner, network and transaction status.';
    return sendJson(response, 400, { error: message });
  }
}

const files = {
  'index.html': 'text/html; charset=utf-8',
  'app.js': 'text/javascript; charset=utf-8',
  'styles.css': 'text/css; charset=utf-8',
  'landing.css': 'text/css; charset=utf-8',
  'landing.js': 'text/javascript; charset=utf-8',
  'landing.html': 'text/html; charset=utf-8',
  'dist/wallet.js': 'text/javascript; charset=utf-8',
};

export function startDashboard({ market, readOnlyOrigin } = {}) {
  const server = createServer(async (request, response) => {
    const path = new URL(request.url, 'http://localhost').pathname;
    if (market && (path === '/api/market/market-data' || path === '/api/leash/prepare' ||
      path === '/api/leash/submit' || path === '/api/leash/deliver')) {
      return market(request, response);
    }
    if (path.startsWith('/api/')) {
      if (readOnlyOrigin && request.headers.origin === readOnlyOrigin && path.startsWith('/api/agent/')) {
        response.setHeader('Access-Control-Allow-Origin', readOnlyOrigin);
        response.setHeader('Vary', 'Origin');
        if (request.method === 'OPTIONS') {
          response.writeHead(204, {
            'Access-Control-Allow-Methods': 'POST, OPTIONS',
            'Access-Control-Allow-Headers': 'Content-Type',
          });
          return response.end();
        }
      }
      if (!ownerWrites && readOnlyOrigin && request.method === 'GET' &&
        (['/api/mode', '/api/snapshot'].includes(path) || path.startsWith('/api/transaction/')) &&
        request.headers.origin === readOnlyOrigin) {
        response.setHeader('Access-Control-Allow-Origin', readOnlyOrigin);
        response.setHeader('Vary', 'Origin');
      }
      return api(request, response, path, readOnlyOrigin);
    }
    const asset = path.match(/^\/assets\/([a-f0-9]{16}\.(svg|jpg|png)|[a-z-]+\.woff2)$/);
    const script = path === '/landing' ? 'landing.html' : path.slice(1);
    const file = asset ? path.slice(1) : Object.hasOwn(files, script) ? script : 'index.html';
    const type = asset ? { svg: 'image/svg+xml', jpg: 'image/jpeg', png: 'image/png' }[asset[2]] ?? 'font/woff2' : files[file];
    try {
      const content = await readFile(new URL(file, import.meta.url));
      response.writeHead(200, { 'Content-Type': type, 'X-Content-Type-Options': 'nosniff' });
      response.end(content);
    } catch {
      response.writeHead(404).end();
    }
  });
  return server.listen(port, host, () => {
    console.log(`Leash running at http://${host}:${port}`);
  });
}

if (import.meta.main) startDashboard();
