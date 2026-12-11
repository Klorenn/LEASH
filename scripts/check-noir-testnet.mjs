import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { Account, BASE_FEE, Contract, Networks, StrKey, TransactionBuilder, rpc, scValToNative, xdr } from '../apps/web/node_modules/@stellar/stellar-sdk/lib/esm/index.js';

const [verifier, source, directory, ...extra] = process.argv.slice(2);
if (extra.length || !StrKey.isValidContract(verifier || '') ||
    !StrKey.isValidEd25519PublicKey(source || '') || !directory) {
  throw new Error('Usage: node scripts/check-noir-testnet.mjs VERIFIER_C_ADDRESS SOURCE_G_ADDRESS ARTIFACT_DIR');
}

const server = new rpc.Server('https://soroban-testnet.stellar.org', { timeout: 15_000 });
const [network, proof, publicInputs, vk] = await Promise.all([
  server.getNetwork(), ...['proof', 'public_inputs', 'vk'].map(name => readFile(join(directory, name))),
]);
assert.equal(network.passphrase, Networks.TESTNET);
assert.equal(proof.length, 14_592);
assert.equal(vk.length, 1_760);
assert(publicInputs.length > 0 && publicInputs.length % 32 === 0);

const account = await server.getAccount(source);
const contract = new Contract(verifier);
const invoke = (method, ...args) => new TransactionBuilder(new Account(source, account.sequenceNumber()), {
  fee: BASE_FEE, networkPassphrase: Networks.TESTNET,
}).addOperation(contract.call(method, ...args.map(data => xdr.ScVal.scvBytes(data)))).setTimeout(120).build();

const altered = Buffer.from(publicInputs);
altered[altered.length - 25] ^= 1;
const transaction = invoke('verify_proof', publicInputs, proof);
const [deployed, valid, invalid] = await Promise.all([
  server.simulateTransaction(invoke('vk_bytes')),
  server.simulateTransaction(transaction),
  server.simulateTransaction(invoke('verify_proof', altered, proof)),
]);
assert(rpc.Api.isSimulationSuccess(deployed));
assert.deepEqual(Buffer.from(scValToNative(deployed.result.retval)), vk);
assert(rpc.Api.isSimulationSuccess(valid), valid.error);
assert(rpc.Api.isSimulationError(invalid) && invalid.error.includes('Error(Contract, #4)'), invalid.error);

const resources = valid.transactionData.build().resources;
console.log(JSON.stringify({
  verifier, ledger: valid.latestLedger, alteredPublicInputRejected: true,
  proofBytes: proof.length, publicInputsBytes: publicInputs.length,
  unsignedTransactionBytes: Buffer.from(rpc.assembleTransaction(transaction, valid).build().toXDR(), 'base64').length,
  instructions: resources.instructions, diskReadBytes: resources.diskReadBytes,
  writeBytes: resources.writeBytes, minResourceFeeStroops: valid.minResourceFee,
}, null, 2));
