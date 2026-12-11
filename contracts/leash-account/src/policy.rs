use alloc::{string::String, vec, vec::Vec};
use leash_policy_core as core_policy;
use soroban_sdk::{Address, Env};

use crate::{Asset, Config, Error, PolicyRules, X402Challenge};

pub const TESTNET: &str = "stellar:testnet";
pub const TESTNET_PASSPHRASE: &[u8] = b"Test SDF Network ; September 2015";
const MAX_CHALLENGE_TEXT_LEN: u32 = 2_048;
const MAX_ORACLE_AGE: u64 = 86_400;
const MAX_CLOCK_SKEW: u64 = 300;

pub fn address_bytes(address: &Address) -> Result<core_policy::AddressBytes, Error> {
    let address = address.to_string();
    let mut bytes = [0; core_policy::STRKEY_LEN];
    if address.len() as usize != bytes.len() {
        return Err(Error::InvalidConfig);
    }
    address.copy_into_slice(&mut bytes);
    let strkey = core::str::from_utf8(&bytes).map_err(|_| Error::InvalidConfig)?;
    core_policy::AddressBytes::from_strkey(strkey).ok_or(Error::InvalidConfig)
}

pub fn require_contract(address: &Address) -> Result<(), Error> {
    if address_bytes(address)?.address_type != core_policy::AddressBytes::CONTRACT_TYPE {
        return Err(Error::InvalidConfig);
    }
    Ok(())
}

pub fn canonical_policy(
    env: &Env,
    config: &Config,
    version: u64,
    rules: &PolicyRules,
) -> Result<core_policy::Policy, Error> {
    let recipients = &rules.allowed_recipients;
    if recipients.is_empty() || recipients.len() as usize > core_policy::MAX_ALLOWED_RECIPIENTS {
        return Err(Error::InvalidPolicy);
    }
    let mut allowed_recipients = Vec::with_capacity(recipients.len() as usize);
    for recipient in recipients {
        let address = address_bytes(&recipient).map_err(|_| Error::InvalidPolicy)?;
        if recipient == env.current_contract_address() || allowed_recipients.contains(&address) {
            return Err(Error::InvalidPolicy);
        }
        allowed_recipients.push(address);
    }

    if rules.daily_limit <= 0
        || rules.reference_price <= 0
        || rules
            .reference_price
            .checked_mul(core_policy::BASIS_POINTS)
            .is_none()
        || rules.max_price_drop_bps > core_policy::BASIS_POINTS as u32
        || !(1..=MAX_ORACLE_AGE).contains(&rules.max_oracle_age)
        || rules.allowed_clock_skew > MAX_CLOCK_SKEW
    {
        return Err(Error::InvalidPolicy);
    }
    if let Asset::Stellar(address) = &rules.oracle_asset {
        require_contract(address).map_err(|_| Error::InvalidPolicy)?;
    }
    Ok(core_policy::Policy {
        version,
        network_id: core_policy::network_id(TESTNET),
        smart_account: address_bytes(&env.current_contract_address())?,
        agent: address_bytes(&config.agent)?,
        allowed_asset: address_bytes(&config.allowed_asset)?,
        allowed_recipients,
        daily_limit: rules.daily_limit as u128,
        reference_price: rules.reference_price,
        max_price_drop_bps: rules.max_price_drop_bps,
        max_oracle_age: rules.max_oracle_age,
        allowed_clock_skew: rules.allowed_clock_skew,
    })
}

pub fn canonical_challenge(challenge: &X402Challenge) -> Result<core_policy::X402Challenge, Error> {
    fn string(value: &soroban_sdk::String, max_len: u32) -> Result<String, Error> {
        if value.is_empty() || value.len() > max_len {
            return Err(Error::InvalidChallenge);
        }
        let mut bytes = vec![0; value.len() as usize];
        value.copy_into_slice(&mut bytes);
        String::from_utf8(bytes).map_err(|_| Error::InvalidChallenge)
    }

    let amount = string(&challenge.amount, 39)?;
    if amount.starts_with('0') || !amount.bytes().all(|byte| byte.is_ascii_digit()) {
        return Err(Error::InvalidChallenge);
    }
    Ok(core_policy::X402Challenge {
        network: string(&challenge.network, TESTNET.len() as u32)?,
        scheme: string(&challenge.scheme, 5)?,
        amount,
        asset: string(&challenge.asset, core_policy::STRKEY_LEN as u32)?,
        pay_to: string(&challenge.pay_to, core_policy::STRKEY_LEN as u32)?,
        resource: string(&challenge.resource, MAX_CHALLENGE_TEXT_LEN)?,
        identifier: string(&challenge.identifier, 128)?,
        expiration: challenge.expiration,
    })
}

pub fn evaluation_error(error: core_policy::PolicyError) -> Error {
    use core_policy::PolicyError::*;
    match error {
        InvalidAmount => Error::InvalidAmount,
        InvalidRecipient => Error::InvalidRecipient,
        InvalidNetwork
        | MissingChallenge
        | InvalidChallenge
        | InvalidChallengeAmount
        | DeadlineAfterChallenge => Error::InvalidChallenge,
        DeadlineExpired => Error::Expired,
        InvalidPolicy | InvalidRecipientAllowlist | InvalidMaxPriceDrop => Error::InvalidPolicy,
        InvalidPolicyVersion => Error::PolicyVersionMismatch,
        LimitExceeded | SpendingOverflow => Error::LimitExceeded,
        InvalidOraclePrice | PriceArithmeticOverflow => Error::InvalidOraclePrice,
        StaleOracle => Error::StaleOracle,
        FutureOracle | TimestampOverflow => Error::FutureOracle,
        PriceDropExceeded => Error::PriceDropExceeded,
        _ => Error::InvalidJournal,
    }
}
