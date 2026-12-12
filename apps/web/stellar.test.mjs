import assert from 'node:assert/strict';
import test from 'node:test';
import { Account, Address, Keypair, Networks, StrKey, TransactionBuilder, xdr, nativeToScVal, scValToNative } from '@stellar/stellar-sdk';
import { createStellarClient, parseUsdc } from './stellar.mjs';

const accountId = StrKey.encodeContract(Buffer.alloc(32, 1));
const recipient = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2)).publicKey();
const config = nativeToScVal({ owner: new Address(recipient), agent: new Address(recipient), allowed_asset: new Address(accountId) });
const policy = nativeToScVal({ version: 4n });
const payment = nativeToScVal({ recipient: new Address(recipient), amount: 10_000_000n });
const simulation = retval => ({ result: { retval }, events: [], transactionData: {}, latestLedger: 3000 });

test('converts exact USDC units without floating-point rounding', () => {
  assert.equal(parseUsdc('50.0000001'), 500000001n);
  assert.equal(parseUsdc('0.0000001'), 1n);
  for (const invalid of ['0', '-1', '1e2', '1.00000001']) assert.throws(() => parseUsdc(invalid));
});

test('reads the UTC spending window and maps confirmed payment events', async () => {
  const hash = 'f'.repeat(64);
  const server = {
    getNetwork: async () => ({ passphrase: Networks.TESTNET }),
    getLatestLedger: async () => ({ sequence: 3000, closeTime: '172800' }),
    getEvents: async ({ filters, startLedger }) => {
      assert.equal(startLedger, 1500);
      assert.equal(scValToNative(xdr.ScVal.fromXDR(filters[0].topics[0][0], 'base64')), 'payment_executed');
      return { events: [{
        topic: [nativeToScVal('payment_executed', { type: 'symbol' }), nativeToScVal(Buffer.alloc(32, 4)), new Address(recipient).toScVal()],
        value: payment, ledger: 2900, txHash: hash, ledgerClosedAt: '2026-12-11T00:00:00Z',
      }] };
    },
    simulateTransaction: async transaction => {
      const invocation = transaction.operations[0].func.invokeContract;
      switch (invocation.functionName.toString()) {
        case 'config': return simulation(config);
        case 'active_policy': return simulation(policy);
        case 'balance': return simulation(nativeToScVal(90_000_000n));
        case 'spending':
          assert.equal(scValToNative(invocation.args[1]), 2n);
          return simulation(nativeToScVal(10_000_000n));
        default: assert.fail('Unexpected invocation');
      }
    },
  };
  const snapshot = await createStellarClient({ contractId: accountId, server }).snapshot();
  assert.equal(snapshot.balance, 90_000_000n);
  assert.equal(snapshot.spent, 10_000_000n);
  assert.equal(snapshot.payments[0].id, '04'.repeat(32));
  assert.equal(snapshot.payments[0].recipient, recipient);
  assert.equal(snapshot.payments[0].hash, hash);
});

test('refuses an RPC on the wrong network before reading state', async () => {
  const server = { getNetwork: async () => ({ passphrase: Networks.PUBLIC }) };
  await assert.rejects(createStellarClient({ contractId: accountId, server }).snapshot(), /Testnet/);
});

test('only submits an owner transaction matching its prepared hash', async () => {
  const owner = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
  const server = {
    getNetwork: async () => ({ passphrase: Networks.TESTNET }),
    simulateTransaction: async () => simulation(config),
    getAccount: async () => new Account(owner.publicKey(), '42'),
    prepareTransaction: async transaction => transaction,
    sendTransaction: async transaction => {
      assert.equal(transaction.operations[0].func.invokeContract.functionName.toString(), 'set_paused');
      return { status: 'PENDING' };
    },
  };
  const client = createStellarClient({ contractId: accountId, server });
  await assert.rejects(client.prepare({ address: Keypair.random().publicKey(), action: 'pause' }), /owner/);
  const prepared = await client.prepare({ address: owner.publicKey(), action: 'pause' });
  await assert.rejects(client.submit(prepared.xdr), /sign/);
  const transaction = TransactionBuilder.fromXDR(prepared.xdr, Networks.TESTNET);
  transaction.sign(owner);
  assert.deepEqual(await client.submit(transaction.toXDR()), { hash: Buffer.from(transaction.hash()).toString('hex') });
});

test('prepares agent replacement only for the current owner and keeps owner signature required', async () => {
  const owner = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 2));
  const newAgent = Keypair.fromRawEd25519Seed(Buffer.alloc(32, 9));
  const server = {
    getNetwork: async () => ({ passphrase: Networks.TESTNET }),
    simulateTransaction: async () => simulation(config),
    getAccount: async () => new Account(owner.publicKey(), '42'),
    prepareTransaction: async transaction => transaction,
    sendTransaction: async transaction => {
      assert.equal(transaction.operations[0].func.invokeContract.functionName.toString(), 'set_agent');
      assert.equal(scValToNative(transaction.operations[0].func.invokeContract.args[0]), newAgent.publicKey());
      return { status: 'PENDING' };
    },
  };
  const client = createStellarClient({ contractId: accountId, server });
  await assert.rejects(client.prepareAgentChange({ address: Keypair.random().publicKey(), agent: newAgent.publicKey() }), /owner/);
  const prepared = await client.prepareAgentChange({ address: owner.publicKey(), agent: newAgent.publicKey() });
  await assert.rejects(client.submit(prepared.xdr), /sign/);
  const transaction = TransactionBuilder.fromXDR(prepared.xdr, Networks.TESTNET);
  transaction.sign(owner);
  assert.deepEqual(await client.submit(transaction.toXDR()), { hash: Buffer.from(transaction.hash()).toString('hex') });
});
