use leash_policy_core::ProofJournal;
use soroban_sdk::{Bytes, BytesN, Env, contractclient};

use crate::{Config, Error, PolicyRules};

#[contractclient(name = "UltraHonkClient")]
#[allow(dead_code)]
pub trait UltraHonk {
    fn vk_bytes(env: Env) -> Bytes;
    fn verify_proof(env: Env, public_inputs: Bytes, proof: Bytes);
}

pub fn check_key(env: &Env, config: &Config) -> Result<(), Error> {
    let verifier = UltraHonkClient::new(env, &config.verifier);
    let Ok(Ok(key)) = verifier.try_vk_bytes() else {
        return Err(Error::InvalidProof);
    };
    let hash: BytesN<32> = env.crypto().sha256(&key).into();
    if key.len() != 1760 || hash != config.image_id {
        return Err(Error::InvalidProof);
    }
    Ok(())
}

fn public_inputs(
    env: &Env,
    journal: &ProofJournal,
    rules: &PolicyRules,
    expiration: u64,
) -> Result<Bytes, Error> {
    // The proof uses the quote's time as a stable lower bound. The account
    // separately checks the actual ledger time against the quote and deadline.
    let mut fields = [[0_u8; 32]; 89];
    for (field, value) in fields.iter_mut().zip([
        u64::try_from(journal.amount).map_err(|_| Error::InvalidProof)?,
        u64::try_from(journal.spent_before).map_err(|_| Error::InvalidProof)?,
        u64::try_from(rules.daily_limit).map_err(|_| Error::InvalidProof)?,
        journal.oracle_timestamp,
        expiration,
        journal.deadline,
        journal.oracle_timestamp,
        rules.max_oracle_age,
        u64::try_from(journal.oracle_price).map_err(|_| Error::InvalidProof)?,
        u64::try_from(journal.oracle_reference_price).map_err(|_| Error::InvalidProof)?,
        u64::from(journal.max_price_drop_bps),
    ]) {
        field[24..].copy_from_slice(&value.to_be_bytes());
    }
    // Membership of this full typed address was checked against the policy.
    for (index, byte) in journal.recipient.address_key.iter().enumerate() {
        fields[11 + index][31] = *byte;
        fields[43 + index][31] = *byte;
    }
    for (field, chunk) in fields[75..].iter_mut().zip(journal.encode().chunks(31)) {
        field[1..1 + chunk.len()].copy_from_slice(chunk);
    }
    Ok(Bytes::from_slice(env, fields.as_flattened()))
}

pub fn verify(
    env: &Env,
    config: &Config,
    journal: &ProofJournal,
    rules: &PolicyRules,
    expiration: u64,
    seal: &Bytes,
) -> Result<(), Error> {
    if seal.len() != 14_592 {
        return Err(Error::InvalidProof);
    }
    check_key(env, config)?;
    let inputs = public_inputs(env, journal, rules, expiration)?;
    let verifier = UltraHonkClient::new(env, &config.verifier);
    if !matches!(verifier.try_verify_proof(&inputs, seal), Ok(Ok(()))) {
        return Err(Error::InvalidProof);
    }
    Ok(())
}
