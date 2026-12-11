use leash_policy_core::{
    AddressBytes, OracleSnapshot, PaymentIntent, Policy, PolicyInput, ProofJournal, X402Challenge,
    action_hash, domain_separator, evaluate, network_id, policy_hash, x402_challenge_hash,
};
use risc0_zkvm::{ExecutorEnv, ProverOpts, Receipt, compute_image_id, default_prover, sha::Digest};

include!(concat!(env!("OUT_DIR"), "/methods.rs"));

pub struct ExecutionReport {
    pub receipt: Receipt,
    pub journal: ProofJournal,
}

pub fn execute_policy(input: &PolicyInput) -> Result<ExecutionReport, Box<dyn std::error::Error>> {
    execute_guest(
        input,
        &ProverOpts::default(),
        POLICY_GUEST_ELF,
        POLICY_GUEST_ID.into(),
    )
}

pub fn execute_policy_with_guest(
    input: &PolicyInput,
    opts: &ProverOpts,
    guest: &[u8],
) -> Result<ExecutionReport, Box<dyn std::error::Error>> {
    let expected =
        evaluate(input).map_err(|reason| format!("policy rejected input: {reason:?}"))?;
    let report = execute_guest(input, opts, guest, compute_image_id(guest)?)?;
    if report.journal != expected {
        return Err("guest journal differs from the locally accepted payment".into());
    }
    Ok(report)
}

fn execute_guest(
    input: &PolicyInput,
    opts: &ProverOpts,
    guest: &[u8],
    image_id: Digest,
) -> Result<ExecutionReport, Box<dyn std::error::Error>> {
    let env = ExecutorEnv::builder().write(input)?.build()?;
    let receipt = default_prover().prove_with_opts(env, guest, opts)?.receipt;
    receipt.verify(image_id)?;

    let journal = ProofJournal::decode(&receipt.journal.bytes)
        .ok_or("guest returned an invalid Proof Journal v1")?;
    Ok(ExecutionReport { receipt, journal })
}

/// Deterministic public demo input. It contains no keys or secrets.
pub fn demo_input() -> PolicyInput {
    let account =
        AddressBytes::from_strkey("GAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAWHF")
            .unwrap();
    let asset =
        AddressBytes::from_strkey("CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA")
            .unwrap();
    let recipient = AddressBytes::account([7; 32]);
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
            asset: "CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA".into(),
            amount: "25".into(),
            pay_to: "GADQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOBYHA4DQOZPI".into(),
            resource: "https://seller.example/resource".into(),
            identifier: "challenge-1".into(),
            expiration: 1_800_000_600,
        },
        oracle: OracleSnapshot {
            price: 900,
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
