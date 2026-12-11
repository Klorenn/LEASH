import assert from 'node:assert/strict';
import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createFileManager, compile } from '@noir-lang/noir_wasm';
import { Noir } from '@noir-lang/noir_js';
import { UltraHonkBackend } from '@aztec/bb.js';

const elapsed = from => Number((performance.now() - from).toFixed(1));
const start = performance.now();
const compiler = createFileManager(fileURLToPath(new URL('.', import.meta.url)));
const { program } = await compile(compiler, undefined, () => {});
const compileMs = elapsed(start);
const noir = new Noir(program);
const provider = Array(32).fill('7');
const input = {
  amount: '10000',
  spent_before: '0',
  daily_limit: '500000000',
  timestamp: '1796991296',
  expires_at: '1796991596',
  deadline: '1796991550',
  quote_time: '1796991200',
  max_age: '360',
  price: '11700666045645',
  reference_price: '11700666045645',
  maximum_drop_bps: '1000',
  recipient: provider,
  approved_provider: provider,
};
function encodeFixture(payment) {
  const journal = Buffer.alloc(410);
  journal.writeUInt16LE(1, 0);
  for (const [field, offset] of [
    ['amount', 198], ['spent_before', 294], ['price', 310],
    ['reference_price', 326], ['quote_time', 342], ['deadline', 370],
  ]) {
    journal.writeBigUInt64LE(BigInt(payment[field]), offset);
  }
  journal.writeUInt16LE(Number(payment.maximum_drop_bps), 350);
  Buffer.from(payment.recipient.map(Number)).copy(journal, 166);
  return journal;
}
const journal = encodeFixture(input);
input.journal = Array.from(journal, String);
const packedJournal = Buffer.alloc(434);
journal.copy(packedJournal);
const witnessStart = performance.now();
const { witness } = await noir.execute(input);
const witnessMs = elapsed(witnessStart);
const backend = new UltraHonkBackend(program.bytecode, {
  threads: 1,
  crsPath: process.env.LEASH_NOIR_CRS_DIR,
});
try {
  const options = { keccak: true };
  const firstStart = performance.now();
  const { proof, publicInputs } = await backend.generateProof(witness, options);
  const firstProofMs = elapsed(firstStart);
  for (let chunk = 0; chunk < 14; chunk++) {
    const expected = packedJournal.subarray(chunk * 31, (chunk + 1) * 31);
    assert.equal(BigInt(publicInputs.at(chunk - 14)), BigInt('0x' + expected.toString('hex')));
  }
  const warmStart = performance.now();
  const warm = await backend.generateProof(witness, options);
  const warmProofMs = elapsed(warmStart);

  const verifyStart = performance.now();
  assert.equal(await backend.verifyProof(warm, options), true);
  const verifyMs = elapsed(verifyStart);
  const changed = [...publicInputs];
  changed[changed.length - 1] = '0x' + (BigInt(changed.at(-1)) ^ (1n << 192n)).toString(16).padStart(64, '0');
  assert.equal(await backend.verifyProof({ proof, publicInputs: changed }, options), false);
  for (const rejected of [
    { amount: '500000001' },
    { expires_at: input.timestamp },
    { quote_time: '1796990900' },
    { price: '10000000000000' },
    { recipient: Array(32).fill('8') },
  ]) {
    const payment = { ...input, ...rejected };
    await assert.rejects(noir.execute({ ...payment, journal: Array.from(encodeFixture(payment), String) }));
  }

  const output = process.env.LEASH_NOIR_ARTIFACT_DIR;
  if (output) {
    const key = await backend.getVerificationKey(options);
    const publicInputBytes = Buffer.concat(publicInputs.map(field =>
      Buffer.from(BigInt(field).toString(16).padStart(64, '0'), 'hex')));
    await mkdir(output, { recursive: true });
    await Promise.all([
      writeFile(join(output, 'vk'), key),
      writeFile(join(output, 'proof'), proof),
      writeFile(join(output, 'public_inputs'), publicInputBytes),
    ]);
  }

  console.log(JSON.stringify({
    compileMs, witnessMs, firstProofMs, warmProofMs, verifyMs, proofBytes: proof.length,
    publicInputCount: publicInputs.length, validProofVerified: true,
    changedPublicInputRejected: true, invalidWitnessesRejected: 5,
  }, null, 2));
} finally {
  await backend.destroy();
}
