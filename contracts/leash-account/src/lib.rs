#![no_std]

extern crate alloc;

#[cfg(feature = "noir")]
mod noir;
mod policy;
mod types;

pub use types::*;

use leash_policy_core as core_policy;
#[cfg(not(feature = "noir"))]
use risc0_interface::RiscZeroVerifierClient;
use soroban_sdk::{
    Address, Bytes, BytesN, Env, IntoVal, contract, contractclient, contractimpl, contracttype,
    token,
};

use policy::{
    TESTNET_PASSPHRASE, address_bytes, canonical_challenge, canonical_policy, evaluation_error,
    require_contract,
};

#[cfg(test)]
mod test;

const SECONDS_PER_DAY: u64 = 86_400;
const LEDGERS_PER_DAY: u32 = 17_280;

#[contractclient(name = "ReflectorClient")]
pub trait Reflector {
    fn lastprice(env: Env, asset: Asset) -> Option<PriceData>;
}

#[contracttype]
enum DataKey {
    Config,
    ActiveVersion,
    Policy(u64),
    Spending(Address, u64),
    Nonce(Address, u128),
    Request(BytesN<32>),
    RevokedAgent(Address),
}

#[contract]
pub struct LeashAccount;

#[contractimpl]
impl LeashAccount {
    pub fn __constructor(env: Env, config: Config, rules: PolicyRules) -> Result<(), Error> {
        let ledger_id: BytesN<32> = env
            .crypto()
            .sha256(&Bytes::from_slice(&env, TESTNET_PASSPHRASE))
            .into();
        let account = env.current_contract_address();
        if env.ledger().network_id() != ledger_id
            || config.image_id.to_array() == [0; 32]
            || config.agent_revoked
            || config.owner == account
            || config.agent == account
            || config.agent == config.owner
        {
            return Err(Error::InvalidConfig);
        }
        for contract in [&config.verifier, &config.oracle, &config.allowed_asset] {
            require_contract(contract)?;
            if contract == &account {
                return Err(Error::InvalidConfig);
            }
        }
        address_bytes(&config.owner)?;
        config.owner.require_auth();
        #[cfg(feature = "noir")]
        noir::check_key(&env, &config)?;
        Self::store_policy(&env, &config, 1, rules)?;
        Self::store_config(&env, &config);
        Ok(())
    }

    pub fn config(env: Env) -> Result<Config, Error> {
        env.storage()
            .instance()
            .get(&DataKey::Config)
            .ok_or(Error::InvalidConfig)
    }

    pub fn active_policy(env: Env) -> Result<Policy, Error> {
        Self::policy(env.clone(), Self::version(&env)?).ok_or(Error::InvalidPolicy)
    }

    pub fn policy(env: Env, version: u64) -> Option<Policy> {
        env.storage().persistent().get(&DataKey::Policy(version))
    }

    pub fn spending(env: Env, agent: Address, window: u64) -> i128 {
        env.storage()
            .persistent()
            .get(&DataKey::Spending(agent, window))
            .unwrap_or_default()
    }

    pub fn nonce_used(env: Env, agent: Address, nonce: u128) -> bool {
        env.storage()
            .persistent()
            .has(&DataKey::Nonce(agent, nonce))
    }

    pub fn request(env: Env, request_id: BytesN<32>) -> Option<PaymentRecord> {
        env.storage()
            .persistent()
            .get(&DataKey::Request(request_id))
    }

    /// Reads the latest quote for the active policy directly from Reflector.
    pub fn oracle_quote(env: Env) -> Result<PriceData, Error> {
        let config = Self::config(env.clone())?;
        let policy = Self::active_policy(env.clone())?;
        Self::read_price(&env, &config.oracle, &policy.rules.oracle_asset)
    }

    pub fn set_policy(env: Env, rules: PolicyRules) -> Result<Policy, Error> {
        let config = Self::owner_config(&env)?;
        Self::store_policy(&env, &config, Self::next_version(&env)?, rules)
    }

    pub fn set_paused(env: Env, paused: bool) -> Result<(), Error> {
        let mut config = Self::owner_config(&env)?;
        config.paused = paused;
        Self::store_config(&env, &config);
        if paused {
            Paused {
                agent: config.agent,
            }
            .publish(&env);
        } else {
            Unpaused {
                agent: config.agent,
            }
            .publish(&env);
        }
        Ok(())
    }

    pub fn revoke_agent(env: Env) -> Result<(), Error> {
        let mut config = Self::owner_config(&env)?;
        Self::revoke(&env, &mut config);
        Self::store_config(&env, &config);
        Ok(())
    }

    /// Registers a successor and binds the active policy to the new agent.
    pub fn set_agent(env: Env, agent: Address) -> Result<Policy, Error> {
        let mut config = Self::owner_config(&env)?;
        address_bytes(&agent)?;
        if agent == config.agent || agent == config.owner || agent == env.current_contract_address()
        {
            return Err(Error::InvalidConfig);
        }
        if env
            .storage()
            .persistent()
            .has(&DataKey::RevokedAgent(agent.clone()))
        {
            return Err(Error::AgentRevoked);
        }

        let rules = Self::active_policy(env.clone())?.rules;
        Self::revoke(&env, &mut config);
        let version = Self::next_version(&env)?;
        config.agent = agent.clone();
        config.agent_revoked = false;
        let policy = Self::store_policy(&env, &config, version, rules)?;
        Self::store_config(&env, &config);
        AgentRegistered { agent, version }.publish(&env);
        Ok(policy)
    }

    pub fn transfer_ownership(env: Env, new_owner: Address) -> Result<(), Error> {
        let mut config = Self::owner_config(&env)?;
        address_bytes(&new_owner)?;
        if new_owner == config.agent || new_owner == env.current_contract_address() {
            return Err(Error::InvalidConfig);
        }
        new_owner.require_auth();
        config.owner = new_owner;
        Self::store_config(&env, &config);
        Ok(())
    }

    pub fn withdraw(env: Env, amount: i128) -> Result<(), Error> {
        let config = Self::owner_config(&env)?;
        if amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        Self::transfer(&env, &config.allowed_asset, &config.owner, amount)
    }

    /// Keeps the contract instance and active policy accessible across periods without payments.
    pub fn renew(env: Env) -> Result<(), Error> {
        let version = Self::version(&env)?;
        Self::extend_instance(&env);
        Self::extend_entry(&env, &DataKey::Policy(version));
        Ok(())
    }

    pub fn execute_payment(
        env: Env,
        intent: PaymentIntent,
        challenge: X402Challenge,
        journal: Bytes,
        seal: Bytes,
    ) -> Result<PaymentRecord, Error> {
        let config = Self::config(env.clone())?;
        if intent.agent != config.agent {
            return Err(Error::Unauthorized);
        }
        if journal.len() != core_policy::PROOF_JOURNAL_LEN as u32 {
            return Err(Error::InvalidJournal);
        }
        let challenge = canonical_challenge(&challenge)?;
        let request_id: BytesN<32> = env
            .crypto()
            .sha256(&Bytes::from_slice(&env, challenge.identifier.as_bytes()))
            .into();
        let journal_hash: BytesN<32> = env.crypto().sha256(&journal).into();
        config.agent.require_auth_for_args(
            (request_id.clone(), intent.clone(), journal_hash.clone()).into_val(&env),
        );
        if config.paused {
            return Err(Error::Paused);
        }
        if config.agent_revoked {
            return Err(Error::AgentRevoked);
        }
        if intent.asset != config.allowed_asset {
            return Err(Error::InvalidAsset);
        }
        if intent.amount <= 0 {
            return Err(Error::InvalidAmount);
        }
        let now = env.ledger().timestamp();
        if intent.deadline < now || challenge.expiration <= now {
            return Err(Error::Expired);
        }

        let policy = Self::active_policy(env.clone())?;
        if !policy.rules.active {
            return Err(Error::InvalidPolicy);
        }
        if intent.policy_version != policy.version {
            return Err(Error::PolicyVersionMismatch);
        }
        if !policy.rules.allowed_recipients.contains(&intent.recipient) {
            return Err(Error::InvalidRecipient);
        }
        let persistent = env.storage().persistent();
        let nonce_key = DataKey::Nonce(intent.agent.clone(), intent.nonce);
        let request_key = DataKey::Request(request_id.clone());
        if persistent.has(&nonce_key) {
            return Err(Error::NonceUsed);
        }
        if persistent.has(&request_key) {
            return Err(Error::RequestProcessed);
        }
        let window = now / SECONDS_PER_DAY;
        let spending_key = DataKey::Spending(intent.agent.clone(), window);
        let spent_before: i128 = persistent.get(&spending_key).unwrap_or_default();
        let spent_after = spent_before
            .checked_add(intent.amount)
            .ok_or(Error::LimitExceeded)?;
        if spent_after > policy.rules.daily_limit {
            return Err(Error::LimitExceeded);
        }

        let x402_challenge_hash =
            core_policy::x402_challenge_hash(&challenge).map_err(evaluation_error)?;
        let canonical_policy = canonical_policy(&env, &config, policy.version, &policy.rules)?;
        let mut canonical_intent = core_policy::PaymentIntent {
            domain_separator: core_policy::domain_separator(),
            network_id: canonical_policy.network_id,
            smart_account: canonical_policy.smart_account,
            agent: canonical_policy.agent,
            asset: canonical_policy.allowed_asset,
            recipient: address_bytes(&intent.recipient)?,
            amount: intent.amount as u128,
            x402_challenge_hash,
            policy_hash: policy.policy_hash.to_array(),
            policy_version: intent.policy_version,
            spending_window: window,
            nonce: intent.nonce,
            deadline: intent.deadline,
            action_hash: [0; 32],
        };
        canonical_intent.action_hash = core_policy::action_hash(&canonical_intent);

        let price = Self::read_price(&env, &config.oracle, &policy.rules.oracle_asset)?;
        #[cfg(feature = "noir")]
        let challenge_expiration = challenge.expiration;
        let expected = core_policy::evaluate(&core_policy::PolicyInput {
            intent: canonical_intent,
            policy: canonical_policy,
            challenge,
            oracle: core_policy::OracleSnapshot {
                price: price.price,
                timestamp: price.timestamp,
            },
            ledger_timestamp: now,
            spent_before: spent_before as u128,
            expected_nonce: intent.nonce,
        })
        .map_err(evaluation_error)?;

        // Reconstruct all 410 bytes from authenticated inputs, including the current oracle quote.
        if journal != Bytes::from_slice(&env, &expected.encode()) {
            return Err(Error::InvalidJournal);
        }
        #[cfg(not(feature = "noir"))]
        {
            let verifier = RiscZeroVerifierClient::new(&env, &config.verifier);
            if seal.len() != 260
                || !matches!(
                    verifier.try_verify(&seal, &config.image_id, &journal_hash),
                    Ok(Ok(()))
                )
            {
                return Err(Error::InvalidProof);
            }
        }
        #[cfg(feature = "noir")]
        noir::verify(
            &env,
            &config,
            &expected,
            &policy.rules,
            challenge_expiration,
            &seal,
        )?;

        let record = PaymentRecord {
            action_hash: BytesN::from_array(&env, &expected.action_hash),
            journal_hash: journal_hash.clone(),
            agent: intent.agent.clone(),
            recipient: intent.recipient.clone(),
            amount: intent.amount,
            window,
            nonce: intent.nonce,
            policy_version: policy.version,
        };
        persistent.set(&nonce_key, &true);
        persistent.set(&request_key, &record);
        persistent.set(&spending_key, &spent_after);
        for key in [
            &nonce_key,
            &request_key,
            &spending_key,
            &DataKey::Policy(policy.version),
        ] {
            Self::extend_entry(&env, key);
        }
        Self::extend_instance(&env);

        // Returning a contract error on transfer failure rolls back all the writes above.
        Self::transfer(
            &env,
            &config.allowed_asset,
            &intent.recipient,
            intent.amount,
        )?;
        ProofVerified {
            request_id: request_id.clone(),
            journal_hash,
        }
        .publish(&env);
        NonceConsumed {
            agent: intent.agent.clone(),
            nonce: intent.nonce,
        }
        .publish(&env);
        PaymentExecuted {
            request_id,
            agent: intent.agent,
            recipient: intent.recipient,
            asset: intent.asset,
            amount: intent.amount,
            window,
            action_hash: record.action_hash.clone(),
        }
        .publish(&env);
        Ok(record)
    }
}

impl LeashAccount {
    fn owner_config(env: &Env) -> Result<Config, Error> {
        let config = Self::config(env.clone())?;
        config.owner.require_auth();
        Ok(config)
    }

    fn version(env: &Env) -> Result<u64, Error> {
        env.storage()
            .instance()
            .get(&DataKey::ActiveVersion)
            .ok_or(Error::InvalidPolicy)
    }

    fn next_version(env: &Env) -> Result<u64, Error> {
        Self::version(env)?
            .checked_add(1)
            .ok_or(Error::InvalidPolicy)
    }

    fn store_policy(
        env: &Env,
        config: &Config,
        version: u64,
        rules: PolicyRules,
    ) -> Result<Policy, Error> {
        let canonical = canonical_policy(env, config, version, &rules)?;
        let hash = core_policy::policy_hash(&canonical).map_err(evaluation_error)?;
        let policy = Policy {
            version,
            policy_hash: BytesN::from_array(env, &hash),
            agent: config.agent.clone(),
            allowed_asset: config.allowed_asset.clone(),
            rules,
        };
        let key = DataKey::Policy(version);
        env.storage().persistent().set(&key, &policy);
        env.storage()
            .instance()
            .set(&DataKey::ActiveVersion, &version);
        Self::extend_entry(env, &key);
        Self::extend_instance(env);
        PolicyUpdated {
            version,
            policy_hash: policy.policy_hash.clone(),
        }
        .publish(env);
        Ok(policy)
    }

    fn revoke(env: &Env, config: &mut Config) {
        if !config.agent_revoked {
            config.agent_revoked = true;
            let key = DataKey::RevokedAgent(config.agent.clone());
            env.storage().persistent().set(&key, &true);
            Self::extend_entry(env, &key);
            AgentRevoked {
                agent: config.agent.clone(),
            }
            .publish(env);
        }
    }

    fn store_config(env: &Env, config: &Config) {
        env.storage().instance().set(&DataKey::Config, config);
        Self::extend_instance(env);
    }

    fn read_price(env: &Env, oracle: &Address, asset: &Asset) -> Result<PriceData, Error> {
        match ReflectorClient::new(env, oracle).try_lastprice(asset) {
            Ok(Ok(Some(price))) => Ok(price),
            _ => Err(Error::OracleUnavailable),
        }
    }

    fn transfer(
        env: &Env,
        asset: &Address,
        recipient: &Address,
        amount: i128,
    ) -> Result<(), Error> {
        let from = env.current_contract_address();
        let client = token::TokenClient::new(env, asset);
        match client.try_transfer(&from, recipient, &amount) {
            Ok(Ok(())) => Ok(()),
            _ => Err(Error::TransferFailed),
        }
    }

    fn ttl(env: &Env) -> (u32, u32) {
        let target = env.storage().max_ttl().min(30 * LEDGERS_PER_DAY);
        (target / 2, target)
    }

    fn extend_instance(env: &Env) {
        let (threshold, target) = Self::ttl(env);
        env.storage().instance().extend_ttl(threshold, target);
    }

    fn extend_entry(env: &Env, key: &DataKey) {
        let (threshold, target) = Self::ttl(env);
        env.storage()
            .persistent()
            .extend_ttl(key, threshold, target);
    }
}
