#![no_std]

extern crate alloc;

use alloc::{string::String, vec::Vec};
use core::fmt::Write;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

pub const BASIS_POINTS: i128 = 10_000;
pub const PROOF_JOURNAL_VERSION: u16 = 1;
pub const ADDRESS_LEN: usize = 33;
/// Canonical Stellar StrKey length for `G...`/`C...` addresses.
pub const STRKEY_LEN: usize = 56;
pub const MAX_ALLOWED_RECIPIENTS: usize = 16;
// 2 + 32 + 32 + 4*33 + 16 + 32 + 32 + 8 + 8 + 16 + 16 + 16 + 8 + 4 + 16 + 8 + 32.
pub const PROOF_JOURNAL_LEN: usize = 410;
pub const DOMAIN_SEPARATOR_TEXT: &str = "leash/policy-payment/v1";
pub const POLICY_HASH_DOMAIN: &[u8] = b"leash:policy:v1\0";
pub const ACTION_HASH_DOMAIN: &[u8] = b"leash:action:v1\0";
pub const X402_CHALLENGE_DOMAIN: &str = "leash:x402-challenge:v1";

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
pub struct AddressBytes {
    pub address_type: u8,
    pub address_key: [u8; 32],
}

impl AddressBytes {
    pub const ACCOUNT_TYPE: u8 = 0;
    pub const CONTRACT_TYPE: u8 = 1;

    pub const fn account(address_key: [u8; 32]) -> Self {
        Self {
            address_type: Self::ACCOUNT_TYPE,
            address_key,
        }
    }

    pub const fn contract(address_key: [u8; 32]) -> Self {
        Self {
            address_type: Self::CONTRACT_TYPE,
            address_key,
        }
    }

    pub fn from_strkey(strkey: &str) -> Option<Self> {
        // Canonical StrKeys are exactly 56 uppercase Base32 characters. Rejecting
        // the length up front keeps non-canonical encodings (for example an extra
        // trailing character that still decodes to the same 35 bytes) out.
        if strkey.len() != STRKEY_LEN {
            return None;
        }
        let input = strkey.as_bytes();
        // Lowercase input decodes to the same bytes, so it must be rejected as
        // non-canonical before decoding rather than silently uppercased.
        if input.iter().any(u8::is_ascii_lowercase) {
            return None;
        }
        let decoded = decode_base32(input)?;
        if decoded.len() != 35 {
            return None;
        }
        // Stellar StrKey version bytes: account = 6 << 3 (0x30), contract = 2 << 3 (0x10).
        // Muxed accounts (0x60) are intentionally rejected in journal v1.
        let address_type = match decoded[0] {
            48 => Self::ACCOUNT_TYPE,
            16 => Self::CONTRACT_TYPE,
            _ => return None,
        };
        let expected = crc16_xmodem(&decoded[..33]).to_le_bytes();
        if decoded[33..35] != expected {
            return None;
        }
        let mut address_key = [0_u8; 32];
        address_key.copy_from_slice(&decoded[1..33]);
        Some(Self {
            address_type,
            address_key,
        })
    }

    fn is_valid(self) -> bool {
        self.address_type == Self::ACCOUNT_TYPE || self.address_type == Self::CONTRACT_TYPE
    }

    fn append_to(self, output: &mut Vec<u8>) {
        output.push(self.address_type);
        output.extend_from_slice(&self.address_key);
    }
}

#[derive(Clone, Debug, Eq, PartialEq, Deserialize, Serialize)]
pub struct PaymentIntent {
    pub domain_separator: [u8; 32],
    pub network_id: [u8; 32],
    pub smart_account: AddressBytes,
    pub agent: AddressBytes,
    pub asset: AddressBytes,
    pub recipient: AddressBytes,
    pub amount: u128,
    pub x402_challenge_hash: [u8; 32],
    pub policy_hash: [u8; 32],
    pub policy_version: u64,
    pub spending_window: u64,
    pub nonce: u128,
    pub deadline: u64,
    pub action_hash: [u8; 32],
}

#[derive(Clone, Debug, Eq, PartialEq, Deserialize, Serialize)]
pub struct Policy {
    pub version: u64,
    pub network_id: [u8; 32],
    pub smart_account: AddressBytes,
    pub agent: AddressBytes,
    pub allowed_asset: AddressBytes,
    pub allowed_recipients: Vec<AddressBytes>,
    pub daily_limit: u128,
    pub reference_price: i128,
    pub max_price_drop_bps: u32,
    pub max_oracle_age: u64,
    pub allowed_clock_skew: u64,
}

#[derive(Clone, Debug, Eq, PartialEq, Deserialize, Serialize)]
pub struct X402Challenge {
    pub network: String,
    pub scheme: String,
    pub asset: String,
    pub amount: String,
    #[serde(rename = "payTo")]
    pub pay_to: String,
    pub resource: String,
    pub identifier: String,
    pub expiration: u64,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq, Deserialize, Serialize)]
pub struct OracleSnapshot {
    pub price: i128,
    pub timestamp: u64,
}

#[derive(Clone, Debug, Eq, PartialEq, Deserialize, Serialize)]
pub struct PolicyInput {
    pub intent: PaymentIntent,
    pub policy: Policy,
    pub challenge: X402Challenge,
    pub oracle: OracleSnapshot,
    pub ledger_timestamp: u64,
    pub spent_before: u128,
    /// State witness supplied by the host. On-chain replay/state checks remain mandatory.
    pub expected_nonce: u128,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub enum PolicyError {
    InvalidDomain,
    InvalidNetwork,
    InvalidSmartAccount,
    InvalidAgent,
    InvalidAsset,
    InvalidRecipient,
    InvalidRecipientAllowlist,
    InvalidAddress,
    InvalidAmount,
    MissingChallenge,
    InvalidChallenge,
    InvalidChallengeAmount,
    InvalidPolicy,
    InvalidPolicyVersion,
    InvalidSpendingWindow,
    SpendingOverflow,
    LimitExceeded,
    InvalidOraclePrice,
    InvalidMaxPriceDrop,
    StaleOracle,
    FutureOracle,
    TimestampOverflow,
    PriceArithmeticOverflow,
    PriceDropExceeded,
    InvalidNonce,
    DeadlineExpired,
    DeadlineAfterChallenge,
    InvalidAction,
}

#[derive(Clone, Copy, Debug, Eq, PartialEq)]
pub struct ProofJournal {
    pub schema_version: u16,
    pub domain_separator: [u8; 32],
    pub network_id: [u8; 32],
    pub smart_account: AddressBytes,
    pub agent: AddressBytes,
    pub asset: AddressBytes,
    pub recipient: AddressBytes,
    pub amount: u128,
    pub x402_challenge_hash: [u8; 32],
    pub policy_hash: [u8; 32],
    pub policy_version: u64,
    pub spending_window: u64,
    pub spent_before: u128,
    pub oracle_price: i128,
    pub oracle_reference_price: i128,
    pub oracle_timestamp: u64,
    pub max_price_drop_bps: u32,
    pub nonce: u128,
    pub deadline: u64,
    pub action_hash: [u8; 32],
}

macro_rules! put {
    ($bytes:ident, $offset:ident, $value:expr) => {{
        let field = $value;
        let end = $offset + field.len();
        $bytes[$offset..end].copy_from_slice(&field);
        $offset = end;
    }};
}

macro_rules! take {
    ($bytes:ident, $start:expr, $len:expr, $type:ty) => {
        <$type>::from_le_bytes($bytes[$start..$start + $len].try_into().ok()?)
    };
}

impl ProofJournal {
    pub fn encode(self) -> [u8; PROOF_JOURNAL_LEN] {
        let mut bytes = [0_u8; PROOF_JOURNAL_LEN];
        let mut offset = 0;
        put!(bytes, offset, self.schema_version.to_le_bytes());
        put!(bytes, offset, self.domain_separator);
        put!(bytes, offset, self.network_id);
        for address in [self.smart_account, self.agent, self.asset, self.recipient] {
            bytes[offset] = address.address_type;
            offset += 1;
            put!(bytes, offset, address.address_key);
        }
        put!(bytes, offset, self.amount.to_le_bytes());
        put!(bytes, offset, self.x402_challenge_hash);
        put!(bytes, offset, self.policy_hash);
        put!(bytes, offset, self.policy_version.to_le_bytes());
        put!(bytes, offset, self.spending_window.to_le_bytes());
        put!(bytes, offset, self.spent_before.to_le_bytes());
        put!(bytes, offset, self.oracle_price.to_le_bytes());
        put!(bytes, offset, self.oracle_reference_price.to_le_bytes());
        put!(bytes, offset, self.oracle_timestamp.to_le_bytes());
        put!(bytes, offset, self.max_price_drop_bps.to_le_bytes());
        put!(bytes, offset, self.nonce.to_le_bytes());
        put!(bytes, offset, self.deadline.to_le_bytes());
        put!(bytes, offset, self.action_hash);
        debug_assert_eq!(offset, PROOF_JOURNAL_LEN);
        bytes
    }

    pub fn decode(bytes: &[u8]) -> Option<Self> {
        if bytes.len() != PROOF_JOURNAL_LEN
            || u16::from_le_bytes(bytes[0..2].try_into().ok()?) != PROOF_JOURNAL_VERSION
        {
            return None;
        }
        let address = |start: usize| -> Option<AddressBytes> {
            let address = AddressBytes {
                address_type: bytes[start],
                address_key: bytes[start + 1..start + 33].try_into().ok()?,
            };
            address.is_valid().then_some(address)
        };
        Some(Self {
            schema_version: PROOF_JOURNAL_VERSION,
            domain_separator: bytes[2..34].try_into().ok()?,
            network_id: bytes[34..66].try_into().ok()?,
            smart_account: address(66)?,
            agent: address(99)?,
            asset: address(132)?,
            recipient: address(165)?,
            amount: take!(bytes, 198, 16, u128),
            x402_challenge_hash: bytes[214..246].try_into().ok()?,
            policy_hash: bytes[246..278].try_into().ok()?,
            policy_version: take!(bytes, 278, 8, u64),
            spending_window: take!(bytes, 286, 8, u64),
            spent_before: take!(bytes, 294, 16, u128),
            oracle_price: take!(bytes, 310, 16, i128),
            oracle_reference_price: take!(bytes, 326, 16, i128),
            oracle_timestamp: take!(bytes, 342, 8, u64),
            max_price_drop_bps: take!(bytes, 350, 4, u32),
            nonce: take!(bytes, 354, 16, u128),
            deadline: take!(bytes, 370, 8, u64),
            action_hash: bytes[378..410].try_into().ok()?,
        })
    }

    pub fn digest(&self) -> [u8; 32] {
        Sha256::digest(self.encode()).into()
    }
}

pub fn domain_separator() -> [u8; 32] {
    Sha256::digest(DOMAIN_SEPARATOR_TEXT.as_bytes()).into()
}

pub fn network_id(network: &str) -> [u8; 32] {
    Sha256::digest(network.as_bytes()).into()
}

pub fn policy_hash(policy: &Policy) -> Result<[u8; 32], PolicyError> {
    if policy.allowed_recipients.is_empty()
        || policy.allowed_recipients.len() > MAX_ALLOWED_RECIPIENTS
        || !policy
            .allowed_recipients
            .iter()
            .copied()
            .all(AddressBytes::is_valid)
    {
        return Err(PolicyError::InvalidRecipientAllowlist);
    }
    let mut bytes = Vec::new();
    bytes.extend_from_slice(POLICY_HASH_DOMAIN);
    bytes.extend_from_slice(&policy.version.to_le_bytes());
    bytes.extend_from_slice(&policy.network_id);
    for address in [policy.smart_account, policy.agent, policy.allowed_asset] {
        if !address.is_valid() {
            return Err(PolicyError::InvalidAddress);
        }
        address.append_to(&mut bytes);
    }
    bytes.push(policy.allowed_recipients.len() as u8);
    for recipient in &policy.allowed_recipients {
        recipient.append_to(&mut bytes);
    }
    bytes.extend_from_slice(&policy.daily_limit.to_le_bytes());
    bytes.extend_from_slice(&policy.reference_price.to_le_bytes());
    bytes.extend_from_slice(&policy.max_price_drop_bps.to_le_bytes());
    bytes.extend_from_slice(&policy.max_oracle_age.to_le_bytes());
    bytes.extend_from_slice(&policy.allowed_clock_skew.to_le_bytes());
    Ok(Sha256::digest(bytes).into())
}

pub fn action_hash(intent: &PaymentIntent) -> [u8; 32] {
    let mut bytes = Vec::new();
    bytes.extend_from_slice(ACTION_HASH_DOMAIN);
    bytes.extend_from_slice(&intent.domain_separator);
    bytes.extend_from_slice(&intent.network_id);
    for address in [
        intent.smart_account,
        intent.agent,
        intent.asset,
        intent.recipient,
    ] {
        address.append_to(&mut bytes);
    }
    bytes.extend_from_slice(&intent.amount.to_le_bytes());
    bytes.extend_from_slice(&intent.x402_challenge_hash);
    bytes.extend_from_slice(&intent.policy_hash);
    bytes.extend_from_slice(&intent.policy_version.to_le_bytes());
    bytes.extend_from_slice(&intent.spending_window.to_le_bytes());
    bytes.extend_from_slice(&intent.nonce.to_le_bytes());
    bytes.extend_from_slice(&intent.deadline.to_le_bytes());
    Sha256::digest(bytes).into()
}

pub fn x402_challenge_hash(challenge: &X402Challenge) -> Result<[u8; 32], PolicyError> {
    if challenge.identifier.is_empty() || challenge.resource.is_empty() {
        return Err(PolicyError::MissingChallenge);
    }
    let mut canonical = String::from("{\"amount\":");
    push_json_string(&mut canonical, &challenge.amount);
    canonical.push_str(",\"asset\":");
    push_json_string(&mut canonical, &challenge.asset);
    write!(canonical, ",\"expiration\":{}", challenge.expiration)
        .map_err(|_| PolicyError::InvalidChallenge)?;
    canonical.push_str(",\"identifier\":");
    push_json_string(&mut canonical, &challenge.identifier);
    canonical.push_str(",\"network\":");
    push_json_string(&mut canonical, &challenge.network);
    canonical.push_str(",\"payTo\":");
    push_json_string(&mut canonical, &challenge.pay_to);
    canonical.push_str(",\"resource\":");
    push_json_string(&mut canonical, &challenge.resource);
    canonical.push_str(",\"scheme\":");
    push_json_string(&mut canonical, &challenge.scheme);
    canonical.push('}');

    let mut hasher = Sha256::new();
    hasher.update(X402_CHALLENGE_DOMAIN.as_bytes());
    hasher.update([0]);
    hasher.update(canonical.as_bytes());
    Ok(hasher.finalize().into())
}

pub fn evaluate(input: &PolicyInput) -> Result<ProofJournal, PolicyError> {
    let intent = &input.intent;
    let policy = &input.policy;
    if intent.domain_separator != domain_separator() {
        return Err(PolicyError::InvalidDomain);
    }
    if intent.network_id != policy.network_id
        || intent.network_id != network_id(&input.challenge.network)
    {
        return Err(PolicyError::InvalidNetwork);
    }
    if intent.smart_account != policy.smart_account || !intent.smart_account.is_valid() {
        return Err(PolicyError::InvalidSmartAccount);
    }
    if intent.agent != policy.agent || !intent.agent.is_valid() {
        return Err(PolicyError::InvalidAgent);
    }
    if intent.asset != policy.allowed_asset || !intent.asset.is_valid() {
        return Err(PolicyError::InvalidAsset);
    }
    if !intent.recipient.is_valid() {
        return Err(PolicyError::InvalidAddress);
    }
    let computed_policy_hash = policy_hash(policy)?;
    if !policy.allowed_recipients.contains(&intent.recipient) {
        return Err(PolicyError::InvalidRecipient);
    }
    if intent.amount == 0 {
        return Err(PolicyError::InvalidAmount);
    }
    let computed_challenge_hash = x402_challenge_hash(&input.challenge)?;
    if intent.x402_challenge_hash == [0; 32]
        || intent.x402_challenge_hash != computed_challenge_hash
    {
        return Err(PolicyError::InvalidChallenge);
    }
    if input.challenge.scheme != "exact"
        || AddressBytes::from_strkey(&input.challenge.asset) != Some(intent.asset)
        || AddressBytes::from_strkey(&input.challenge.pay_to) != Some(intent.recipient)
    {
        return Err(PolicyError::InvalidChallenge);
    }
    if parse_decimal_u128(&input.challenge.amount) != Some(intent.amount) {
        return Err(PolicyError::InvalidChallengeAmount);
    }
    if intent.policy_hash != computed_policy_hash || policy.version == 0 {
        return Err(PolicyError::InvalidPolicy);
    }
    if intent.policy_version != policy.version {
        return Err(PolicyError::InvalidPolicyVersion);
    }
    if intent.spending_window != input.ledger_timestamp / 86_400 {
        return Err(PolicyError::InvalidSpendingWindow);
    }
    let spent_after = input
        .spent_before
        .checked_add(intent.amount)
        .ok_or(PolicyError::SpendingOverflow)?;
    if spent_after > policy.daily_limit {
        return Err(PolicyError::LimitExceeded);
    }
    if input.oracle.price <= 0 || policy.reference_price <= 0 {
        return Err(PolicyError::InvalidOraclePrice);
    }
    if policy.max_price_drop_bps > BASIS_POINTS as u32 {
        return Err(PolicyError::InvalidMaxPriceDrop);
    }
    let oldest_timestamp = input
        .oracle
        .timestamp
        .checked_add(policy.max_oracle_age)
        .ok_or(PolicyError::TimestampOverflow)?;
    if oldest_timestamp < input.ledger_timestamp {
        return Err(PolicyError::StaleOracle);
    }
    let latest_timestamp = input
        .ledger_timestamp
        .checked_add(policy.allowed_clock_skew)
        .ok_or(PolicyError::TimestampOverflow)?;
    if input.oracle.timestamp > latest_timestamp {
        return Err(PolicyError::FutureOracle);
    }
    let retained_bps = BASIS_POINTS - i128::from(policy.max_price_drop_bps);
    let scaled_price = input
        .oracle
        .price
        .checked_mul(BASIS_POINTS)
        .ok_or(PolicyError::PriceArithmeticOverflow)?;
    let minimum_price = policy
        .reference_price
        .checked_mul(retained_bps)
        .ok_or(PolicyError::PriceArithmeticOverflow)?;
    if scaled_price < minimum_price {
        return Err(PolicyError::PriceDropExceeded);
    }
    if intent.nonce != input.expected_nonce {
        return Err(PolicyError::InvalidNonce);
    }
    if intent.deadline < input.ledger_timestamp {
        return Err(PolicyError::DeadlineExpired);
    }
    if intent.deadline > input.challenge.expiration {
        return Err(PolicyError::DeadlineAfterChallenge);
    }
    if intent.action_hash != action_hash(intent) {
        return Err(PolicyError::InvalidAction);
    }

    Ok(ProofJournal {
        schema_version: PROOF_JOURNAL_VERSION,
        domain_separator: intent.domain_separator,
        network_id: intent.network_id,
        smart_account: intent.smart_account,
        agent: intent.agent,
        asset: intent.asset,
        recipient: intent.recipient,
        amount: intent.amount,
        x402_challenge_hash: intent.x402_challenge_hash,
        policy_hash: computed_policy_hash,
        policy_version: policy.version,
        spending_window: intent.spending_window,
        spent_before: input.spent_before,
        oracle_price: input.oracle.price,
        oracle_reference_price: policy.reference_price,
        oracle_timestamp: input.oracle.timestamp,
        max_price_drop_bps: policy.max_price_drop_bps,
        nonce: intent.nonce,
        deadline: intent.deadline,
        action_hash: intent.action_hash,
    })
}

fn parse_decimal_u128(value: &str) -> Option<u128> {
    if value.is_empty() || !value.bytes().all(|byte| byte.is_ascii_digit()) {
        return None;
    }
    value.bytes().try_fold(0_u128, |total, digit| {
        total.checked_mul(10)?.checked_add(u128::from(digit - b'0'))
    })
}

fn push_json_string(output: &mut String, value: &str) {
    output.push('"');
    for character in value.chars() {
        match character {
            '"' => output.push_str("\\\""),
            '\\' => output.push_str("\\\\"),
            '\u{08}' => output.push_str("\\b"),
            '\u{0c}' => output.push_str("\\f"),
            '\n' => output.push_str("\\n"),
            '\r' => output.push_str("\\r"),
            '\t' => output.push_str("\\t"),
            c if c <= '\u{1f}' => {
                write!(output, "\\u{:04x}", c as u32).expect("String writes cannot fail");
            }
            c => output.push(c),
        }
    }
    output.push('"');
}

fn decode_base32(input: &[u8]) -> Option<Vec<u8>> {
    let mut output = Vec::with_capacity(input.len() * 5 / 8);
    let mut buffer = 0_u32;
    let mut bits = 0_u8;
    for byte in input {
        // Strictly accept the canonical uppercase Base32 alphabet; lowercase is
        // not silently canonicalized here.
        let value = match byte {
            b'A'..=b'Z' => byte - b'A',
            b'2'..=b'7' => byte - b'2' + 26,
            _ => return None,
        };
        buffer = (buffer << 5) | u32::from(value);
        bits += 5;
        if bits >= 8 {
            bits -= 8;
            output.push(((buffer >> bits) & 0xff) as u8);
        }
    }
    if bits > 0 && buffer & ((1_u32 << bits) - 1) != 0 {
        return None;
    }
    Some(output)
}

fn crc16_xmodem(bytes: &[u8]) -> u16 {
    let mut crc = 0_u16;
    for byte in bytes {
        crc ^= u16::from(*byte) << 8;
        for _ in 0..8 {
            crc = if crc & 0x8000 != 0 {
                (crc << 1) ^ 0x1021
            } else {
                crc << 1
            };
        }
    }
    crc
}

#[cfg(test)]
mod tests {
    use super::*;
    use alloc::string::ToString;
    use alloc::vec;

    type Case = (fn(&mut PolicyInput), PolicyError);

    const ACCOUNT: &str = "GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF";
    const CONTRACT: &str = "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA";
    const MUXED: &str = "MAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAB5IG";
    // 56 canonical Base32 characters -> 35 decoded bytes, version byte 0x60
    // (muxed account) and a valid CRC16-XModem. It must be rejected by version,
    // not by length.
    const MUXED_56: &str = "MAEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQSCIJBEEQTVWN";

    pub fn valid_input() -> PolicyInput {
        let account = AddressBytes::from_strkey(ACCOUNT).unwrap();
        let asset = AddressBytes::from_strkey(CONTRACT).unwrap();
        let recipient = AddressBytes::account([7; 32]);
        let recipient_strkey = "GADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOZPI";
        let ledger_timestamp = 1_800_000_000;
        let mut input = PolicyInput {
            intent: PaymentIntent {
                domain_separator: domain_separator(),
                network_id: network_id("stellar:testnet"),
                smart_account: account,
                agent: account,
                asset,
                recipient,
                amount: 25,
                x402_challenge_hash: [0; 32],
                policy_hash: [0; 32],
                policy_version: 7,
                spending_window: ledger_timestamp / 86_400,
                nonce: 9,
                deadline: 1_800_000_300,
                action_hash: [0; 32],
            },
            policy: Policy {
                version: 7,
                network_id: network_id("stellar:testnet"),
                smart_account: account,
                agent: account,
                allowed_asset: asset,
                allowed_recipients: vec![recipient],
                daily_limit: 100,
                reference_price: 1_000,
                max_price_drop_bps: 1_000,
                max_oracle_age: 300,
                allowed_clock_skew: 30,
            },
            challenge: X402Challenge {
                network: "stellar:testnet".into(),
                scheme: "exact".into(),
                asset: CONTRACT.into(),
                amount: "25".into(),
                pay_to: recipient_strkey.into(),
                resource: "https://seller.example/resource".into(),
                identifier: "challenge-1".into(),
                expiration: 1_800_000_600,
            },
            oracle: OracleSnapshot {
                price: 950,
                timestamp: ledger_timestamp - 10,
            },
            ledger_timestamp,
            spent_before: 50,
            expected_nonce: 9,
        };
        input.intent.policy_hash = policy_hash(&input.policy).unwrap();
        input.intent.x402_challenge_hash = x402_challenge_hash(&input.challenge).unwrap();
        input.intent.action_hash = action_hash(&input.intent);
        input
    }

    fn refresh_action(input: &mut PolicyInput) {
        input.intent.action_hash = action_hash(&input.intent);
    }

    fn with(update: impl Fn(&mut PolicyInput)) -> PolicyInput {
        let mut input = valid_input();
        update(&mut input);
        input
    }

    /// Mutates the policy and re-commits its hash so the test reaches the rule
    /// under examination instead of failing early on the policy commitment.
    fn with_policy(update: impl Fn(&mut Policy)) -> PolicyInput {
        let mut input = valid_input();
        update(&mut input.policy);
        input.intent.policy_hash = policy_hash(&input.policy).unwrap();
        refresh_action(&mut input);
        input
    }

    #[test]
    fn account_and_contract_strkey_vectors() {
        assert_eq!(
            AddressBytes::from_strkey(ACCOUNT),
            Some(AddressBytes::account([0; 32]))
        );
        assert_eq!(
            AddressBytes::from_strkey(CONTRACT),
            Some(AddressBytes::contract([
                80, 69, 205, 94, 192, 114, 154, 118, 143, 213, 173, 2, 80, 88, 82, 223, 79, 2, 141,
                206, 131, 14, 90, 197, 34, 9, 186, 72, 72, 59, 47, 1,
            ]))
        );
        assert_eq!(AddressBytes::from_strkey(&ACCOUNT[..55]), None);
        assert_eq!(AddressBytes::from_strkey(MUXED), None);
        let mut corrupt = ACCOUNT.as_bytes().to_vec();
        corrupt[55] = if corrupt[55] == b'A' { b'B' } else { b'A' };
        assert_eq!(
            AddressBytes::from_strkey(core::str::from_utf8(&corrupt).unwrap()),
            None
        );
    }

    #[test]
    fn rejects_muxed_56_byte_strkey() {
        // The vector is canonical length (56) and passes the CRC, but its
        // version byte is 0x60 (muxed), which journal v1 must reject. If the
        // version match arm accidentally accepted 96, this assertion would
        // return `Some`.
        assert_eq!(MUXED_56.len(), STRKEY_LEN);
        assert_eq!(AddressBytes::from_strkey(MUXED_56), None);
        // The canonical 69-character muxed account stays rejected as well.
        assert_eq!(AddressBytes::from_strkey(MUXED), None);
    }

    #[test]
    fn strkey_rejects_non_canonical_encodings() {
        // Canonical uppercase G/C StrKeys remain accepted.
        assert_eq!(
            AddressBytes::from_strkey(ACCOUNT),
            Some(AddressBytes::account([0; 32]))
        );
        assert_eq!(
            AddressBytes::from_strkey(CONTRACT).map(|address| address.address_type),
            Some(AddressBytes::CONTRACT_TYPE)
        );
        // A trailing character keeps the same decoded bytes but changes the
        // length, so it must be rejected as non-canonical.
        let extended = alloc::format!("{ACCOUNT}A");
        assert_eq!(extended.len(), STRKEY_LEN + 1);
        assert_eq!(AddressBytes::from_strkey(&extended), None);
        // Lowercase decodes to the same bytes but is not canonical.
        let lowercase: alloc::string::String = ACCOUNT
            .chars()
            .map(|character| character.to_ascii_lowercase())
            .collect();
        assert_eq!(lowercase.len(), STRKEY_LEN);
        assert_ne!(lowercase, ACCOUNT);
        assert_eq!(AddressBytes::from_strkey(&lowercase), None);
    }

    #[test]
    fn journal_is_410_bytes_roundtrips_and_checks_version_and_length() {
        let journal = evaluate(&valid_input()).unwrap();
        let bytes = journal.encode();
        assert_eq!(bytes.len(), 410);
        assert_eq!(ProofJournal::decode(&bytes), Some(journal));
        assert_eq!(ProofJournal::decode(&bytes[..409]), None);
        let mut wrong_version = bytes;
        wrong_version[0] = 0;
        assert_eq!(ProofJournal::decode(&wrong_version), None);
        let mut wrong_address = bytes;
        wrong_address[66] = 2;
        assert_eq!(ProofJournal::decode(&wrong_address), None);
    }

    #[test]
    fn address_type_tag_is_committed_and_validated() {
        let journal = evaluate(&valid_input()).unwrap();
        let bytes = journal.encode();
        // Fixed offsets of the four address type tags in the 410-byte layout.
        const TYPE_TAG_OFFSETS: [usize; 4] = [66, 99, 132, 165];
        for offset in TYPE_TAG_OFFSETS {
            let original_tag = bytes[offset];
            assert!(
                original_tag == AddressBytes::ACCOUNT_TYPE
                    || original_tag == AddressBytes::CONTRACT_TYPE
            );
            // Toggling between the two valid tags keeps `decode` valid but the
            // tag is part of the committed bytes, so the digest must change.
            let mut mutated = bytes;
            mutated[offset] = if original_tag == AddressBytes::ACCOUNT_TYPE {
                AddressBytes::CONTRACT_TYPE
            } else {
                AddressBytes::ACCOUNT_TYPE
            };
            let decoded = ProofJournal::decode(&mutated).expect("0 and 1 are valid type tags");
            assert_ne!(decoded.digest(), journal.digest());
        }
        // Any other tag is rejected by `decode` rather than silently accepted.
        let mut invalid = bytes;
        invalid[66] = 2;
        assert_eq!(ProofJournal::decode(&invalid), None);
    }

    #[test]
    fn every_journal_field_changes_the_digest() {
        let original = evaluate(&valid_input()).unwrap();
        let original_digest = original.digest();
        let mutations: [fn(&mut ProofJournal); 19] = [
            |j| j.domain_separator[0] ^= 1,
            |j| j.network_id[0] ^= 1,
            |j| j.smart_account.address_key[0] ^= 1,
            |j| j.agent.address_key[0] ^= 1,
            |j| j.asset.address_key[0] ^= 1,
            |j| j.recipient.address_key[0] ^= 1,
            |j| j.amount += 1,
            |j| j.x402_challenge_hash[0] ^= 1,
            |j| j.policy_hash[0] ^= 1,
            |j| j.policy_version += 1,
            |j| j.spending_window += 1,
            |j| j.spent_before += 1,
            |j| j.oracle_price += 1,
            |j| j.oracle_reference_price += 1,
            |j| j.oracle_timestamp += 1,
            |j| j.max_price_drop_bps += 1,
            |j| j.nonce += 1,
            |j| j.deadline += 1,
            |j| j.action_hash[0] ^= 1,
        ];
        for mutate in mutations {
            let mut changed = original;
            mutate(&mut changed);
            assert_ne!(changed.digest(), original_digest);
        }
    }

    #[test]
    fn identity_and_policy_binding_are_enforced() {
        let cases: [Case; 9] = [
            (
                |i| i.intent.domain_separator[0] ^= 1,
                PolicyError::InvalidDomain,
            ),
            (|i| i.intent.network_id[0] ^= 1, PolicyError::InvalidNetwork),
            (
                |i| i.intent.smart_account.address_key[0] ^= 1,
                PolicyError::InvalidSmartAccount,
            ),
            (
                |i| i.intent.agent.address_key[0] ^= 1,
                PolicyError::InvalidAgent,
            ),
            (
                |i| i.intent.asset.address_key[0] ^= 1,
                PolicyError::InvalidAsset,
            ),
            (
                |i| i.intent.recipient = AddressBytes::account([8; 32]),
                PolicyError::InvalidRecipient,
            ),
            (|i| i.policy.version = 6, PolicyError::InvalidPolicy),
            (
                |i| i.intent.policy_version = 6,
                PolicyError::InvalidPolicyVersion,
            ),
            (|i| i.intent.policy_hash[0] ^= 1, PolicyError::InvalidPolicy),
        ];
        for (mutate, expected) in cases {
            assert_eq!(evaluate(&with(mutate)), Err(expected));
        }
    }

    #[test]
    fn challenge_hash_presence_fields_and_amount_are_enforced() {
        assert_eq!(
            evaluate(&with(|i| i.intent.x402_challenge_hash[0] ^= 1)),
            Err(PolicyError::InvalidChallenge)
        );
        assert_eq!(
            evaluate(&with(|i| i.challenge.identifier.clear())),
            Err(PolicyError::MissingChallenge)
        );
        assert_eq!(
            evaluate(&with(|i| i.challenge.scheme = "upto".into())),
            Err(PolicyError::InvalidChallenge)
        );
        assert_eq!(
            evaluate(&with(|i| i.challenge.amount = "26".into())),
            Err(PolicyError::InvalidChallenge)
        );
        let mut overflow = valid_input();
        overflow.challenge.amount = u128::MAX.to_string() + "0";
        assert_eq!(evaluate(&overflow), Err(PolicyError::InvalidChallenge));
    }

    #[test]
    fn challenge_amount_must_match_intent_exactly() {
        // Re-commit the challenge hash and action hash so the flow reaches the
        // amount comparison instead of failing earlier on `InvalidChallenge`.
        // `"25.0"` is not a canonical integer string, so it must not be
        // silently truncated to 25.
        let mut input = valid_input();
        input.challenge.amount = "25.0".into();
        input.intent.x402_challenge_hash = x402_challenge_hash(&input.challenge).unwrap();
        refresh_action(&mut input);
        assert_eq!(evaluate(&input), Err(PolicyError::InvalidChallengeAmount));
    }

    #[test]
    fn amount_spend_and_overflow_are_enforced() {
        assert_eq!(
            evaluate(&with(|i| i.intent.amount = 0)),
            Err(PolicyError::InvalidAmount)
        );
        assert_eq!(
            evaluate(&with(|i| {
                i.intent.amount = 50;
                i.challenge.amount = "50".into();
                i.intent.x402_challenge_hash = x402_challenge_hash(&i.challenge).unwrap();
                refresh_action(i);
            }))
            .unwrap()
            .amount,
            50
        );
        assert_eq!(
            evaluate(&with(|i| i.spent_before = 76)),
            Err(PolicyError::LimitExceeded)
        );
        assert_eq!(
            evaluate(&with(|i| i.spent_before = u128::MAX)),
            Err(PolicyError::SpendingOverflow)
        );
    }

    #[test]
    fn window_oracle_nonce_and_deadline_are_enforced() {
        let cases: [Case; 9] = [
            (
                |i| i.intent.spending_window += 1,
                PolicyError::InvalidSpendingWindow,
            ),
            (|i| i.oracle.price = 0, PolicyError::InvalidOraclePrice),
            (|i| i.oracle.price = -1, PolicyError::InvalidOraclePrice),
            (
                |i| i.oracle.timestamp = i.ledger_timestamp - 301,
                PolicyError::StaleOracle,
            ),
            (
                |i| i.oracle.timestamp = i.ledger_timestamp + 31,
                PolicyError::FutureOracle,
            ),
            (
                |i| i.oracle.timestamp = u64::MAX,
                PolicyError::TimestampOverflow,
            ),
            (|i| i.expected_nonce += 1, PolicyError::InvalidNonce),
            (
                |i| i.intent.deadline = i.ledger_timestamp - 1,
                PolicyError::DeadlineExpired,
            ),
            (
                |i| i.intent.deadline = i.challenge.expiration + 1,
                PolicyError::DeadlineAfterChallenge,
            ),
        ];
        for (mutate, expected) in cases {
            assert_eq!(evaluate(&with(mutate)), Err(expected));
        }
        assert_eq!(
            evaluate(&with_policy(|p| p.reference_price = -1)),
            Err(PolicyError::InvalidOraclePrice)
        );
        let mut boundary = valid_input();
        boundary.oracle.timestamp = boundary.ledger_timestamp - 300;
        assert!(evaluate(&boundary).is_ok());
        boundary.oracle.timestamp = boundary.ledger_timestamp + 30;
        assert!(evaluate(&boundary).is_ok());
        boundary.intent.deadline = boundary.ledger_timestamp;
        refresh_action(&mut boundary);
        assert!(evaluate(&boundary).is_ok());
    }

    #[test]
    fn price_threshold_bps_and_arithmetic_are_enforced() {
        let mut exact = valid_input();
        exact.oracle.price = 900;
        assert!(evaluate(&exact).is_ok());
        exact.oracle.price = 899;
        assert_eq!(evaluate(&exact), Err(PolicyError::PriceDropExceeded));
        assert_eq!(
            evaluate(&with_policy(|p| p.max_price_drop_bps = 10_001)),
            Err(PolicyError::InvalidMaxPriceDrop)
        );
        assert_eq!(
            evaluate(&with(|i| i.oracle.price = i128::MAX)),
            Err(PolicyError::PriceArithmeticOverflow)
        );
        assert_eq!(
            evaluate(&with_policy(|p| p.reference_price = i128::MAX)),
            Err(PolicyError::PriceArithmeticOverflow)
        );
    }

    #[test]
    fn action_hash_must_cover_the_complete_action() {
        let mut input = valid_input();
        input.intent.nonce += 1;
        input.expected_nonce += 1;
        assert_eq!(evaluate(&input), Err(PolicyError::InvalidAction));
        refresh_action(&mut input);
        assert!(evaluate(&input).is_ok());
    }

    #[test]
    fn shared_typescript_x402_vector() {
        #[derive(Deserialize)]
        struct Vector {
            challenge: X402Challenge,
            sha256: String,
        }
        let vector: Vector =
            serde_json::from_str(include_str!("../../../fixtures/x402-challenge-v1.json")).unwrap();
        let digest = x402_challenge_hash(&vector.challenge).unwrap();
        let actual = digest
            .iter()
            .map(|byte| alloc::format!("{byte:02x}"))
            .collect::<String>();
        assert_eq!(actual, vector.sha256);
    }
}
