import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { BASE_FEE, Contract, Networks, StrKey, TransactionBuilder, rpc, xdr } from '../apps/web/node_modules/@stellar/stellar-sdk/lib/esm/index.js';

const [verifier, identity, mode, proofFile, ...extra] = process.argv.slice(2);
const usesProofFile = mode === '--proof' && proofFile;
if (extra.length || !StrKey.isValidContract(verifier || '') || !identity ||
  !(usesProofFile || (!proofFile && (!mode || mode === '--send')))) {
  throw new Error('Usage: node scripts/verify-testnet-verifier.mjs VERIFIER_C_ADDRESS SOURCE_IDENTITY [--send | --proof FILE]');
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
const proof = usesProofFile ? JSON.parse(await readFile(proofFile, 'utf8')) : null;
if (usesProofFile && !(/^e71e6620[0-9a-f]{512}$/.test(proof?.seal) &&
  /^[0-9a-f]{64}$/.test(proof.image_id) && /^[0-9a-f]{820}$/.test(proof.journal))) {
  throw new Error('Expected a Leash Groth16 envelope');
}
const seal = proof ? Buffer.from(proof.seal, 'hex') : fixture('TEST_SEAL', 260);
const image = proof ? Buffer.from(proof.image_id, 'hex') : fixture('TEST_IMAGE_ID', 32);
const journal = proof ? Buffer.from(proof.journal, 'hex') : fixture('TEST_JOURNAL', 21);
const digest = createHash('sha256').update(journal).digest();
const altered = Buffer.from(digest);
altered[0] ^= 1;

function invoke(account, journal) {
  return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: network })
    .addOperation(new Contract(verifier).call('verify', ...[seal, image, journal].map(value => xdr.ScVal.scvBytes(value))))
    .setTimeout(120).build();
}

const positive = invoke(await server.getAccount(source), digest);
const valid = await server.simulateTransaction(positive);
if (!rpc.Api.isSimulationSuccess(valid)) throw new Error('Valid proof rejected: ' + valid.error);
const invalid = await server.simulateTransaction(invoke(await server.getAccount(source), altered));
if (!rpc.Api.isSimulationError(invalid) || !invalid.error.includes('Error(Contract, #0)')) {
  throw new Error('Altered journal was not rejected with the expected verifier error');
}
const resources = valid.transactionData.build().resources;
const evidence = {
  network: 'stellar:testnet', verifier, fixture: proof ? 'Leash guest' : 'RISC Zero 3.1 upstream', image: image.toString('hex'),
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
