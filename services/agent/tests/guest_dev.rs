use leash_agent::{demo_input, execute_policy};
use leash_policy_core::evaluate;

#[test]
fn guest_executes_v1_and_rejects_invalid_input_in_dev_mode() {
    // RISC0_DEV_MODE=1: execution only, not a cryptographic proof.
    unsafe { std::env::set_var("RISC0_DEV_MODE", "1") };
    let valid = demo_input();
    let report = execute_policy(&valid).unwrap();
    assert_eq!(report.journal, evaluate(&valid).unwrap());
    assert_eq!(report.receipt.journal.bytes.len(), 410);

    let mut invalid_recipient = valid.clone();
    invalid_recipient.intent.recipient.address_key[0] ^= 1;
    assert!(execute_policy(&invalid_recipient).is_err());

    let mut stale_oracle = valid;
    stale_oracle.oracle.timestamp = stale_oracle.ledger_timestamp - 301;
    assert!(execute_policy(&stale_oracle).is_err());
}
