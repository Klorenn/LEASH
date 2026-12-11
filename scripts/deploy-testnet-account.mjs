import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import {
  Address, BASE_FEE, Networks, Operation, StrKey, TransactionBuilder,
  nativeToScVal, rpc, scValToNative, xdr,
} from '../apps/web/node_modules/@stellar/stellar-sdk/lib/esm/index.js';

const [identity, agent, recipient, verifier, imageId, price, mode, ...extra] = process.argv.slice(2);
if (extra.length || !identity || !StrKey.isValidEd25519PublicKey(agent || '') ||
  !StrKey.isValidEd25519PublicKey(recipient || '') || !StrKey.isValidContract(verifier || '') ||
  !/^[a-f0-9]{64}$/.test(imageId || '') || /^0+$/.test(imageId) ||
  !/^[1-9][0-9]{0,33}$/.test(price || '') || mode !== '--send') {
  throw new Error('Usage: node scripts/deploy-testnet-account.mjs OWNER_IDENTITY AGENT_G_ADDRESS RECIPIENT_G_ADDRESS VERIFIER_C_ADDRESS IMAGE_ID PRICE_ATOMIC --send');
}

const network = Networks.TESTNET;
const server = new rpc.Server(process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org', { timeout: 15_000 });
if ((await server.getNetwork()).passphrase !== network) throw new Error('Expected Stellar Testnet');
const owner = execFileSync('stellar', ['keys', 'address', identity], { encoding: 'utf8' }).trim();
if (owner === agent) throw new Error('Owner and agent identities must differ');

const sha256 = data => createHash('sha256').update(data).digest();
const verifierArtifact = await readFile(process.env.LEASH_VERIFIER_WASM ||
  new URL('../contracts/risc0-verifier/artifacts/risc0_verifier.wasm', import.meta.url));
const verifierOnChain = await server.getContractWasmByContractId(verifier);
if (!sha256(verifierArtifact).equals(sha256(verifierOnChain))) {
  throw new Error('The requested verifier differs from the repository artifact');
}

const wasm = await readFile(new URL('../target/wasm32v1-none/release/leash_account.wasm', import.meta.url));
const wasmHash = sha256(wasm);
const oracle = 'CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63';
const usdc = 'CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA';
const address = value => new Address(value).toScVal();
const map = fields => xdr.ScVal.scvMap(Object.entries(fields)
  .sort(([a], [b]) => a < b ? -1 : 1)
  .map(([key, val]) => new xdr.ScMapEntry({ key: xdr.ScVal.scvSymbol(key), val })));
const config = map({
  owner: address(owner),
  agent: address(agent),
  verifier: address(verifier),
  allowed_asset: address(usdc),
  oracle: address(oracle),
  image_id: xdr.ScVal.scvBytes(Buffer.from(imageId, 'hex')),
  paused: nativeToScVal(false),
  agent_revoked: nativeToScVal(false),
});
const rules = map({
  daily_limit: nativeToScVal(500_000_000n, { type: 'i128' }),
  allowed_recipients: xdr.ScVal.scvVec([address(recipient)]),
  oracle_asset: xdr.ScVal.scvVec([xdr.ScVal.scvSymbol('Other'), xdr.ScVal.scvSymbol('XLM')]),
  reference_price: nativeToScVal(BigInt(price), { type: 'i128' }),
  max_price_drop_bps: nativeToScVal(1000, { type: 'u32' }),
  max_oracle_age: nativeToScVal(360n, { type: 'u64' }),
  allowed_clock_skew: nativeToScVal(0n, { type: 'u64' }),
  active: nativeToScVal(true),
});

async function execute(operation) {
  const unsigned = new TransactionBuilder(await server.getAccount(owner), { fee: BASE_FEE, networkPassphrase: network })
    .addOperation(operation).setTimeout(120).build();
  const prepared = await server.prepareTransaction(unsigned);
  const signedXdr = execFileSync('stellar', ['tx', 'sign', '--network', 'testnet', '--sign-with-key', identity], {
    input: prepared.toXDR() + '\n', encoding: 'utf8',
  }).trim();
  const signed = TransactionBuilder.fromXDR(signedXdr, network);
  const hash = Buffer.from(prepared.hash()).toString('hex');
  if (Buffer.from(signed.hash()).toString('hex') !== hash) throw new Error('Signed transaction changed');
  const accepted = await server.sendTransaction(signed);
  if (accepted.status !== 'PENDING' && accepted.status !== 'DUPLICATE') {
    throw new Error('RPC did not accept transaction ' + hash + ': ' + accepted.status);
  }
  console.error('Submitted Testnet transaction ' + hash);
  const confirmed = await server.pollTransaction(hash, { attempts: 8 });
  if (confirmed.status !== 'SUCCESS') throw new Error('Transaction ' + hash + ': ' + confirmed.status);
  return { hash, confirmed };
}

const upload = await execute(Operation.uploadContractWasm({ wasm }));
const salt = sha256([owner, agent, recipient, verifier, imageId, price].join(':'));
const deployment = await execute(Operation.createCustomContract({
  address: new Address(owner), wasmHash, salt, constructorArgs: [config, rules],
}));
const account = scValToNative(deployment.confirmed.returnValue);
if (!StrKey.isValidContract(account || '')) throw new Error('Constructor returned no contract address');
console.log(JSON.stringify({
  network: 'stellar:testnet', account, owner, agent, recipient, usdc, oracle, verifier, imageId, price,
  accountWasmSha256: wasmHash.toString('hex'), verifierWasmSha256: sha256(verifierArtifact).toString('hex'),
  uploadHash: upload.hash, uploadLedger: upload.confirmed.ledger,
  deployHash: deployment.hash, deployLedger: deployment.confirmed.ledger,
}, null, 2));
