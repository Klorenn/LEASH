use soroban_sdk::{
    Address, BytesN, String, Symbol, Vec, contracterror, contractevent, contracttype,
};

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Config {
    pub owner: Address,
    pub agent: Address,
    pub verifier: Address,
    /// Stellar Asset Contract holding and transferring the USDC units.
    pub allowed_asset: Address,
    pub oracle: Address,
    pub image_id: BytesN<32>,
    pub paused: bool,
    pub agent_revoked: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub enum Asset {
    Stellar(Address),
    Other(Symbol),
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PriceData {
    pub price: i128,
    pub timestamp: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PolicyRules {
    pub daily_limit: i128,
    pub allowed_recipients: Vec<Address>,
    pub oracle_asset: Asset,
    pub reference_price: i128,
    pub max_price_drop_bps: u32,
    pub max_oracle_age: u64,
    pub allowed_clock_skew: u64,
    pub active: bool,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Policy {
    pub version: u64,
    pub policy_hash: BytesN<32>,
    pub agent: Address,
    pub allowed_asset: Address,
    pub rules: PolicyRules,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentIntent {
    pub agent: Address,
    pub recipient: Address,
    pub asset: Address,
    pub amount: i128,
    pub policy_version: u64,
    pub nonce: u128,
    pub deadline: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct X402Challenge {
    pub network: String,
    pub scheme: String,
    pub asset: String,
    pub amount: String,
    pub pay_to: String,
    pub resource: String,
    pub identifier: String,
    pub expiration: u64,
}

#[contracttype]
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PaymentRecord {
    pub action_hash: BytesN<32>,
    pub journal_hash: BytesN<32>,
    pub agent: Address,
    pub recipient: Address,
    pub amount: i128,
    pub window: u64,
    pub nonce: u128,
    pub policy_version: u64,
}

#[contracterror]
#[derive(Clone, Copy, Debug, Eq, PartialEq)]
#[repr(u32)]
pub enum Error {
    InvalidConfig = 1,
    Unauthorized = 2,
    Paused = 3,
    AgentRevoked = 4,
    InvalidAmount = 5,
    Expired = 6,
    LimitExceeded = 7,
    InvalidJournal = 8,
    InvalidProof = 9,
    InvalidChallenge = 10,
    InvalidPolicy = 11,
    PolicyVersionMismatch = 12,
    InvalidAsset = 13,
    InvalidRecipient = 14,
    NonceUsed = 15,
    RequestProcessed = 16,
    OracleUnavailable = 17,
    StaleOracle = 18,
    FutureOracle = 19,
    InvalidOraclePrice = 20,
    PriceDropExceeded = 21,
    TransferFailed = 22,
}

#[contractevent]
pub struct PolicyUpdated {
    #[topic]
    pub version: u64,
    pub policy_hash: BytesN<32>,
}

#[contractevent]
pub struct Paused {
    #[topic]
    pub agent: Address,
}

#[contractevent]
pub struct Unpaused {
    #[topic]
    pub agent: Address,
}

#[contractevent]
pub struct AgentRevoked {
    #[topic]
    pub agent: Address,
}

#[contractevent]
pub struct AgentRegistered {
    #[topic]
    pub agent: Address,
    pub version: u64,
}

#[contractevent]
pub struct ProofVerified {
    #[topic]
    pub request_id: BytesN<32>,
    pub journal_hash: BytesN<32>,
}

#[contractevent]
pub struct NonceConsumed {
    #[topic]
    pub agent: Address,
    #[topic]
    pub nonce: u128,
}

#[contractevent]
pub struct PaymentExecuted {
    #[topic]
    pub request_id: BytesN<32>,
    #[topic]
    pub agent: Address,
    pub recipient: Address,
    pub asset: Address,
    pub amount: i128,
    pub window: u64,
    pub action_hash: BytesN<32>,
}
