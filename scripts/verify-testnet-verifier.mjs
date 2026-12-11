import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { BASE_FEE, Contract, Networks, StrKey, TransactionBuilder, rpc, xdr } from '../apps/web/node_modules/@stellar/stellar-sdk/lib/esm/index.js';

const [verifier, identity, mode, ...extra] = process.argv.slice(2);
if (extra.length || !StrKey.isValidContract(verifier || '') || !identity || (mode && mode !== '--send')) {
  throw new Error('Usage: node scripts/verify-testnet-verifier.mjs VERIFIER_C_ADDRESS SOURCE_IDENTITY [--send]');
}

const server = new rpc.Server(process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org', { timeout: 15_000 });
const network = Networks.TESTNET;
if ((await server.getNetwork()).passphrase !== network) throw new Error('Expected Stellar Testnet');
const source = execFileSync('stellar', ['keys', 'address', identity], { encoding: 'utf8' }).trim();
const fixtureSource = await readFile(new URL('../contracts/risc0-verifier/src/test.rs', import.meta.url), 'utf8');
function fixture(name, length) {
  const text = fixtureSource.match(new RegExp('const ' + name + ': \\[u8; ' + length + '\\] = \\[([\\s\\S]*?)\\];'))?.[1];
  const bytes = Buffer.from((text?.match(/0x[a-f\d]{2}/g) || []).map(value => Number(value)));
  if (bytes.length !== length) throw new Error('Unexpected fixture data length');
  return bytes;
}
const seal = fixture('TEST_SEAL', 260);
const image = fixture('TEST_IMAGE_ID', 32);
const digest = createHash('sha256').update(fixture('TEST_JOURNAL', 21)).digest();
const altered = Buffer.from(digest);
altered[0] ^= 1;

function invoke(account, journal) {
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: network })
    .addOperation(new Contract(verifier).call('verify', ...[seal, image, journal].map(value => xdr.ScVal.scvBytes(value))))
    .setTimeout(120).build();
}

const positive = invoke(await server.getAccount(source), digest);
const valid = await server.simulateTransaction(positive);
if (!rpc.Api.isSimulationSuccess(valid)) throw new Error('Valid upstream proof rejected: ' + valid.error);
const invalid = await server.simulateTransaction(invoke(await server.getAccount(source), altered));
if (!rpc.Api.isSimulationError(invalid)) throw new Error('Altered upstream journal accepted');
const resources = valid.transactionData.build().resources;
const evidence = {
  network: 'stellar:testnet', verifier, fixture: 'RISC Zero 3.1 upstream', image: image.toString('hex'),
  selector: seal.subarray(0, 4).toString('hex'), sealBytes: seal.length, validSimulationLedger: valid.latestLedger,
  invalidSimulationLedger: invalid.latestLedger, invalidSimulationError: invalid.error.split('\n')[0],
  minResourceFee: valid.minResourceFee,
  instructions: resources.instructions, diskReadBytes: resources.diskReadBytes, writeBytes: resources.writeBytes,
  readOnlyEntries: resources.footprint.readOnly.length, readWriteEntries: resources.footprint.readWrite.length,
};
if (mode === '--send') {
  const prepared = rpc.assembleTransaction(positive, valid).build();
  const signedXdr = execFileSync('stellar', ['tx', 'sign', '--network', 'testnet', '--sign-with-key', identity], {
    input: prepared.toXDR() + '\n', encoding: 'utf8',
  }).trim();
  const signed = TransactionBuilder.fromXDR(signedXdr, network);
  const hash = Buffer.from(prepared.hash()).toString('hex');
  if (Buffer.from(signed.hash()).toString('hex') !== hash) throw new Error('Signed transaction changed');
  const sent = await server.sendTransaction(signed);
  if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') throw new Error('RPC did not accept ' + hash);
  const confirmed = await server.pollTransaction(hash, { attempts: 8 });
  if (confirmed.status !== 'SUCCESS') throw new Error('Transaction ' + hash + ': ' + confirmed.status);
  Object.assign(evidence, { transaction: hash, ledger: confirmed.ledger });
}
console.log(JSON.stringify(evidence, null, 2));
