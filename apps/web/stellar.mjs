import {
  Account, Address, BASE_FEE, Contract, Networks, StrKey, Transaction,
  TransactionBuilder, nativeToScVal, rpc, scValToNative, xdr,
} from '@stellar/stellar-sdk';

const passphrase = Networks.TESTNET;
const readSource = 'GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF';
const eventTopic = nativeToScVal('payment_executed', { type: 'symbol' }).toXDR('base64');
const readInt = (value, min, max) => {
  if (typeof value !== 'string' || !/^\d{1,39}$/.test(value)) throw new Error('Invalid integer');
  const parsed = BigInt(value);
  if (parsed < min || parsed > max) throw new Error('Integer outside policy limits');
  return parsed;
};

export function parseUsdc(value) {
  if (typeof value !== 'string' || !/^\d{1,32}(\.\d{1,7})?$/.test(value)) {
    throw new Error('USDC requires up to seven decimal places');
  }
  const [whole, fraction = ''] = value.split('.');
  return readInt(whole + fraction.padEnd(7, '0'), 1n, (1n << 127n) - 1n);
}

export function createStellarClient({
  contractId = process.env.LEASH_ACCOUNT_CONTRACT_ID || process.env.LEASH_ACCOUNT_CONTRACT,
  rpcUrl = process.env.STELLAR_RPC_URL || 'https://soroban-testnet.stellar.org',
  server = new rpc.Server(rpcUrl, { timeout: 12_000 }),
} = {}) {
  if (!contractId) return null;
  if (!StrKey.isValidContract(contractId)) throw new Error('Invalid Leash account contract ID');
  const contract = new Contract(contractId);
  const prepared = new Map();

  async function checkNetwork() {
    if ((await server.getNetwork()).passphrase !== passphrase) throw new Error('RPC is not on Stellar Testnet');
  }

  function transaction(account, operation) {
    return new TransactionBuilder(account, { fee: BASE_FEE, networkPassphrase: passphrase })
      .addOperation(operation).setTimeout(120).build();
  }

  async function read(target, method, ...params) {
    const tx = transaction(new Account(readSource, '0'), target.call(method, ...params));
    const simulation = await server.simulateTransaction(tx);
    if (!rpc.Api.isSimulationSuccess(simulation) || !simulation.result) {
      throw new Error('Contract read failed: ' + method);
    }
    return { data: scValToNative(simulation.result.retval), ledger: simulation.latestLedger };
  }

  async function recentPayments(sequence) {
    const filters = [{ type: 'contract', contractIds: [contractId], topics: [[eventTopic, '*', '*']] }];
    const limit = 200;
    const payments = [];
    let cursor;
    let complete = false;
    for (let page = 0; page < 5; page++) {
      const range = cursor ? { cursor } : { startLedger: Math.max(1, sequence - 1500), endLedger: sequence + 1 };
      const result = await server.getEvents({ ...range, filters, limit });
      for (const event of result.events) {
        if (event.ledger > sequence) break;
        payments.push({
          id: Buffer.from(scValToNative(event.topic[1])).toString('hex'),
          agent: scValToNative(event.topic[2]),
          ...scValToNative(event.value),
          hash: event.txHash,
          ledger: event.ledger,
          time: event.ledgerClosedAt,
        });
      }
      if (result.events.length < limit || result.events.at(-1)?.ledger > sequence) {
        complete = true;
        break;
      }
      if (!result.cursor || result.cursor === cursor) break;
      cursor = result.cursor;
    }
    return { payments: payments.reverse(), complete };
  }

  async function snapshot() {
    await checkNetwork();
    for (let attempt = 0; attempt < 4; attempt++) {
      const [configResult, policyResult, ledger] = await Promise.all([
        read(contract, 'config'), read(contract, 'active_policy'), server.getLatestLedger(),
      ]);
      const sequence = Number(ledger.sequence);
      if ([configResult, policyResult].some(result => result.ledger !== sequence)) continue;
      const { data: config } = configResult;
      const { data: policy } = policyResult;
      const window = Math.floor(Number(ledger.closeTime) / 86_400);
      if (!Number.isSafeInteger(window) || window <= 0) throw new Error('Ledger close time unavailable');
      const [balance, spent] = await Promise.allSettled([
        read(new Contract(config.allowed_asset), 'balance', new Address(contractId).toScVal()),
        read(contract, 'spending', new Address(config.agent).toScVal(), nativeToScVal(window, { type: 'u64' })),
      ]);
      if ([balance, spent].some(result => result.status === 'fulfilled' && result.value.ledger !== sequence)) continue;
      const history = await recentPayments(sequence).catch(() => ({ payments: null, complete: false }));
      return {
        contractId, ledger: sequence, window, config, policy,
        payments: history.payments, paymentHistoryComplete: history.complete,
        balance: balance.status === 'fulfilled' ? balance.value.data : null,
        spent: spent.status === 'fulfilled' ? spent.value.data : null,
      };
    }
    throw new Error('Stellar ledger moved during state reads. Refresh and retry');
  }

  async function prepare({ address, action, draft }) {
    if (!StrKey.isValidEd25519PublicKey(address)) throw new Error('Select a Stellar account in Freighter');
    await checkNetwork();
    const { data: config } = await read(contract, 'config');
    if (address !== config.owner) throw new Error('The connected wallet is not the owner of this Leash account');
    let operation;
    if (action === 'pause' || action === 'resume') {
      operation = contract.call('set_paused', nativeToScVal(action === 'pause'));
    } else if (action === 'revoke') {
      operation = contract.call('revoke_agent');
    } else if (action === 'publish') {
      const { data: { rules } } = await read(contract, 'active_policy');
      const recipients = draft.recipients.trim().split(/\s+/);
      if (recipients.length > 16 || new Set(recipients).size !== recipients.length ||
        recipients.some(value => !StrKey.isValidEd25519PublicKey(value) && !StrKey.isValidContract(value))) {
        throw new Error('Enter one to sixteen unique Stellar recipients');
      }
      const fields = {
        active: nativeToScVal(rules.active),
        allowed_clock_skew: nativeToScVal(rules.allowed_clock_skew, { type: 'u64' }),
        allowed_recipients: xdr.ScVal.scvVec(recipients.map(value => new Address(value).toScVal())),
        daily_limit: nativeToScVal(parseUsdc(draft.limit), { type: 'i128' }),
        oracle_asset: xdr.ScVal.scvVec([
          nativeToScVal(rules.oracle_asset[0], { type: 'symbol' }),
          rules.oracle_asset[0] === 'Stellar' ? new Address(rules.oracle_asset[1]).toScVal() :
            nativeToScVal(rules.oracle_asset[1], { type: 'symbol' }),
        ]),
        max_oracle_age: nativeToScVal(readInt(draft.maxAge, 1n, 86400n), { type: 'u64' }),
        max_price_drop_bps: nativeToScVal(readInt(draft.dropBps, 0n, 10000n), { type: 'u32' }),
        reference_price: nativeToScVal(readInt(draft.referencePrice, 1n, (1n << 127n) - 1n), { type: 'i128' }),
      };
      const entries = Object.entries(fields).sort(([a], [b]) => a < b ? -1 : 1).map(([key, val]) =>
        new xdr.ScMapEntry({ key: nativeToScVal(key, { type: 'symbol' }), val }));
      operation = contract.call('set_policy', xdr.ScVal.scvMap(entries));
    } else {
      throw new Error('Unsupported owner action');
    }
    const envelope = await server.prepareTransaction(transaction(await server.getAccount(address), operation));
    const now = Date.now();
    for (const [hash, expires] of prepared) if (expires <= now) prepared.delete(hash);
    if (prepared.size >= 128) throw new Error('Too many pending signatures. Try again in two minutes');
    prepared.set(Buffer.from(envelope.hash()).toString('hex'), now + 120_000);
    return { xdr: envelope.toXDR(), networkPassphrase: passphrase };
  }

  async function prepareAgentChange({ address, agent }) {
    if (!StrKey.isValidEd25519PublicKey(address) || !StrKey.isValidEd25519PublicKey(agent)) {
      throw new Error('Use valid Stellar public addresses for the owner and new agent');
    }
    await checkNetwork();
    const { data: config } = await read(contract, 'config');
    if (address !== config.owner) throw new Error('Connect the registered Leash owner in Freighter');
    if (agent === config.owner || agent === contractId) throw new Error('The owner cannot also be the agent');
    if (agent === config.agent) throw new Error('This account is already the registered agent');
    const envelope = await server.prepareTransaction(transaction(
      await server.getAccount(address),
      contract.call('set_agent', new Address(agent).toScVal()),
    ));
    const now = Date.now();
    for (const [hash, expires] of prepared) if (expires <= now) prepared.delete(hash);
    if (prepared.size >= 128) throw new Error('Too many pending signatures. Try again in two minutes');
    prepared.set(Buffer.from(envelope.hash()).toString('hex'), now + 120_000);
    return { xdr: envelope.toXDR(), networkPassphrase: passphrase };
  }

  async function submit(signedXdr) {
    const tx = TransactionBuilder.fromXDR(signedXdr, passphrase);
    if (!(tx instanceof Transaction)) throw new Error('Expected a signed transaction envelope');
    const hash = Buffer.from(tx.hash()).toString('hex');
    if (!tx.signatures.length || (prepared.get(hash) ?? 0) <= Date.now()) {
      throw new Error('Prepare and sign this owner operation again');
    }
    await checkNetwork();
    const sent = await server.sendTransaction(tx);
    if (sent.status !== 'PENDING' && sent.status !== 'DUPLICATE') throw new Error('Stellar RPC rejected submission: ' + sent.status);
    return { hash };
  }

  async function transactionStatus(hash) {
    if (!/^[a-f0-9]{64}$/.test(hash)) throw new Error('Invalid transaction hash');
    await checkNetwork();
    const result = await server.getTransaction(hash);
    return { status: result.status, ledger: result.ledger };
  }

  return { snapshot, prepare, prepareAgentChange, submit, transactionStatus };
}
