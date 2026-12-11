#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { UltraHonkBackend } from '@aztec/bb.js';
import { Noir } from '@noir-lang/noir_js';
import { compile, createFileManager } from '@noir-lang/noir_wasm';

if (process.argv.slice(2).join(' ') !== 'prove --input -') {
  throw new Error('Usage: prove.mjs prove --input -');
}
// Reserve stdout for a single JSON envelope.
console.log = console.error;

const data = [];
for await (const chunk of process.stdin) data.push(chunk);
const input = JSON.parse(Buffer.concat(data).toString());
const { intent, policy, challenge, oracle, spent_before: spent } = input;
const journal = Buffer.alloc(410);
journal.writeUInt16LE(1, 0);
for (const [offset, value] of [
  [2, intent.domain_separator], [34, intent.network_id],
  [214, intent.x402_challenge_hash], [246, intent.policy_hash], [378, intent.action_hash],
]) {
  if (value.length !== 32) throw new Error('Invalid journal hash length');
  Buffer.from(value).copy(journal, offset);
}
for (const [index, address] of [intent.smart_account, intent.agent, intent.asset, intent.recipient].entries()) {
  const offset = 66 + 33 * index;
  journal[offset] = address.address_type;
  if (address.address_key.length !== 32) throw new Error('Invalid journal address length');
  Buffer.from(address.address_key).copy(journal, offset + 1);
}
for (const [offset, value] of [
  [198, intent.amount], [294, spent], [310, oracle.price], [326, policy.reference_price],
  [354, intent.nonce],
]) {
  const integer = BigInt(value);
  journal.writeBigUInt64LE(integer & 0xffff_ffff_ffff_ffffn, offset);
  journal.writeBigUInt64LE(integer >> 64n, offset + 8);
}
for (const [offset, value] of [
  [278, intent.policy_version], [286, intent.spending_window],
  [342, oracle.timestamp], [370, intent.deadline],
]) {
  journal.writeBigUInt64LE(BigInt(value), offset);
}
journal.writeUInt32LE(Number(policy.max_price_drop_bps), 350);

const programPath = fileURLToPath(new URL('.', import.meta.url));
const { program } = await compile(createFileManager(programPath), undefined, () => {});
const noir = new Noir(program);
const backend = new UltraHonkBackend(program.bytecode, {
  threads: 1, crsPath: process.env.LEASH_NOIR_CRS_DIR,
});
try {
  const options = { keccak: true };
  const key = await backend.getVerificationKey(options);
  const { witness } = await noir.execute({
    amount: intent.amount,
    spent_before: spent,
    daily_limit: policy.daily_limit,
    timestamp: oracle.timestamp,
    expires_at: challenge.expiration,
    deadline: intent.deadline,
    quote_time: oracle.timestamp,
    max_age: policy.max_oracle_age,
    price: oracle.price,
    reference_price: policy.reference_price,
    maximum_drop_bps: policy.max_price_drop_bps,
    recipient: intent.recipient.address_key.map(String),
    approved_provider: intent.recipient.address_key.map(String),
    journal: Array.from(journal, String),
  });
  const { proof } = await backend.generateProof(witness, options);
  process.stdout.write(JSON.stringify({
    image_id: createHash('sha256').update(key).digest('hex'),
    journal: journal.toString('hex'),
    seal: Buffer.from(proof).toString('hex'),
  }) + '\n');
} finally {
  await backend.destroy();
}
