// Modified by Leash: added negative verification tests for altered claims/seals.
extern crate std;

use risc0_interface::VerifierError;
use soroban_sdk::{Bytes, BytesN, Env};
use std::println;

use crate::{RiscZeroGroth16Verifier, RiscZeroGroth16VerifierClient};

// Fixture source: risc0/risc0-ethereum, commit 11a9b6272ea3640005ae11dd826dbaaa2f56cd02,
// contracts/test/TestReceiptV3_1.sol (Apache-2.0).

/// Test seal data for benchmarks
const TEST_SEAL: [u8; 260] = [
    0xe7, 0x1e, 0x66, 0x20, 0x21, 0xa0, 0xc8, 0x1a, 0x5c, 0xc1, 0xc5, 0xcd, 0xda, 0xbc, 0x3e, 0xef,
    0xe6, 0xa3, 0x84, 0x13, 0x15, 0xad, 0x1a, 0x1c, 0xd7, 0x4d, 0xa3, 0xf3, 0x4d, 0xb1, 0xdb, 0x91,
    0xd0, 0x12, 0x40, 0xa7, 0x0b, 0x22, 0x0d, 0x06, 0x9e, 0x77, 0x4d, 0xa5, 0x2f, 0x06, 0xc0, 0xd0,
    0xca, 0x16, 0x6b, 0x21, 0x9f, 0x0e, 0x1b, 0x05, 0x48, 0xa0, 0x82, 0x70, 0xfa, 0x88, 0xf5, 0xe7,
    0x1a, 0x55, 0xbb, 0x29, 0x11, 0xfb, 0xa8, 0xd9, 0xc5, 0x29, 0x68, 0x29, 0x58, 0x94, 0xf9, 0xb6,
    0xe1, 0x80, 0x4a, 0xfc, 0xda, 0x16, 0xb6, 0x69, 0x56, 0xad, 0x97, 0x3a, 0x29, 0x0c, 0xb8, 0xd6,
    0x73, 0x68, 0x13, 0x50, 0x2b, 0x33, 0x6b, 0x4e, 0xc0, 0x38, 0x2a, 0xb1, 0xa7, 0x50, 0x87, 0x81,
    0xf3, 0xe1, 0xa8, 0xd7, 0xea, 0x73, 0xd4, 0x49, 0x13, 0x82, 0xca, 0xe3, 0x9e, 0xc9, 0xf1, 0x4a,
    0xff, 0x07, 0xf5, 0x36, 0x23, 0xbc, 0x5d, 0x3d, 0x6a, 0x71, 0x8a, 0x68, 0x65, 0x88, 0xbd, 0x60,
    0x27, 0xb1, 0x71, 0x31, 0x10, 0x03, 0x1c, 0x85, 0xfa, 0x34, 0x11, 0x7a, 0x4f, 0xed, 0x94, 0xd9,
    0x8a, 0x41, 0xfe, 0x8e, 0x0b, 0xcf, 0x57, 0x2d, 0x33, 0x89, 0xee, 0xdc, 0xc3, 0x4e, 0xc0, 0x0b,
    0xd1, 0xaa, 0x57, 0x1b, 0x0b, 0xca, 0xa8, 0x0a, 0xf1, 0x3b, 0x30, 0xbf, 0x3c, 0xb2, 0x67, 0x41,
    0xe5, 0x6d, 0xea, 0xbb, 0x23, 0xd1, 0xab, 0xf7, 0xef, 0xdf, 0xba, 0x3f, 0x55, 0x52, 0x36, 0x87,
    0xce, 0x10, 0xef, 0x22, 0x0c, 0x8d, 0x6d, 0x87, 0x9f, 0x2e, 0x91, 0x61, 0x68, 0x4f, 0x04, 0x4e,
    0x6e, 0x35, 0x97, 0xa2, 0x08, 0x7d, 0x05, 0x0b, 0x68, 0x7d, 0x22, 0x42, 0x47, 0x6d, 0xde, 0x08,
    0xf7, 0x89, 0xd7, 0x26, 0x63, 0x5f, 0x51, 0xcc, 0xd6, 0xfc, 0x21, 0x60, 0x91, 0x29, 0x7f, 0x0b,
    0x7b, 0x41, 0x6a, 0x6a,
];

/// Test image ID (hex decoded)
const TEST_IMAGE_ID: [u8; 32] = [
    0xc9, 0x24, 0x14, 0xd8, 0x0c, 0xde, 0xb4, 0x3b, 0xa0, 0xf4, 0xff, 0x48, 0x82, 0x44, 0x7c, 0x21,
    0xf1, 0x8b, 0x54, 0x7d, 0x41, 0xff, 0xa5, 0x06, 0xa8, 0x4d, 0xa1, 0x64, 0xe8, 0xe3, 0x1f, 0x7d,
];

/// Test journal data
const TEST_JOURNAL: [u8; 21] = [
    0x6a, 0x75, 0x73, 0x74, 0x20, 0x61, 0x20, 0x73, 0x69, 0x6d, 0x70, 0x6c, 0x65, 0x20, 0x72, 0x65,
    0x63, 0x65, 0x69, 0x70, 0x74,
];

/// Helper to setup test environment and client
fn setup_test() -> (Env, RiscZeroGroth16VerifierClient<'static>) {
    let env = Env::default();
    let contract_id = if let Some(path) = std::env::var_os("LEASH_VERIFIER_TEST_WASM") {
        let wasm = std::fs::read(path).expect("read verifier Wasm");
        env.register(wasm.as_slice(), ())
    } else {
        env.register(RiscZeroGroth16Verifier, ())
    };
    let client = RiscZeroGroth16VerifierClient::new(&env, &contract_id);
    (env, client)
}

/// Helper to prepare test inputs
fn prepare_inputs(env: &Env) -> (Bytes, BytesN<32>, BytesN<32>) {
    let seal = Bytes::from_slice(env, &TEST_SEAL);
    let image_id = BytesN::from_array(env, &TEST_IMAGE_ID);
    let journal_digest = env.crypto().sha256(&Bytes::from_slice(env, &TEST_JOURNAL));
    (seal, image_id, journal_digest.into())
}

#[test]
fn test_verify_proof() {
    let (env, client) = setup_test();
    let (seal, image_id, journal_digest) = prepare_inputs(&env);

    assert_eq!(client.verify(&seal, &image_id, &journal_digest), ());
}

#[test]
fn test_altered_journal_is_rejected() {
    let (env, client) = setup_test();
    let (seal, image_id, _) = prepare_inputs(&env);
    let mut altered_journal = TEST_JOURNAL;
    altered_journal[0] ^= 1;
    let altered_journal_digest = env
        .crypto()
        .sha256(&Bytes::from_slice(&env, &altered_journal));

    assert_eq!(
        client.try_verify(&seal, &image_id, &altered_journal_digest.into()),
        Err(Ok(VerifierError::InvalidProof))
    );
}

#[test]
fn test_altered_image_id_is_rejected() {
    let (env, client) = setup_test();
    let (seal, _, journal_digest) = prepare_inputs(&env);
    let mut altered_image_id = TEST_IMAGE_ID;
    altered_image_id[0] ^= 1;

    assert_eq!(
        client.try_verify(
            &seal,
            &BytesN::from_array(&env, &altered_image_id),
            &journal_digest,
        ),
        Err(Ok(VerifierError::InvalidProof))
    );
}

#[test]
fn test_altered_seal_is_rejected() {
    let (env, client) = setup_test();
    let (_, image_id, journal_digest) = prepare_inputs(&env);
    let mut altered_seal = TEST_SEAL;
    altered_seal[259] ^= 1;

    assert!(matches!(
        client.try_verify(
            &Bytes::from_slice(&env, &altered_seal),
            &image_id,
            &journal_digest,
        ),
        Err(Err(_))
    ));
}

fn assert_malformed_seal(env: &Env, client: &RiscZeroGroth16VerifierClient, seal: Bytes) {
    let (_, image_id, journal_digest) = prepare_inputs(env);
    assert_eq!(
        client.try_verify(&seal, &image_id, &journal_digest),
        Err(Ok(VerifierError::MalformedSeal))
    );
}

#[test]
fn test_empty_seal_is_rejected() {
    let (env, client) = setup_test();
    assert_malformed_seal(&env, &client, Bytes::from_slice(&env, &[]));
}

#[test]
fn test_259_byte_seal_is_rejected() {
    let (env, client) = setup_test();
    assert_malformed_seal(&env, &client, Bytes::from_slice(&env, &TEST_SEAL[..259]));
}

#[test]
fn test_261_byte_seal_is_rejected() {
    let (env, client) = setup_test();
    let mut seal = [0u8; 261];
    seal[..260].copy_from_slice(&TEST_SEAL);
    assert_malformed_seal(&env, &client, Bytes::from_slice(&env, &seal));
}

#[test]
fn test_altered_selector_is_rejected() {
    let (env, client) = setup_test();
    let (_, image_id, journal_digest) = prepare_inputs(&env);
    let mut altered_seal = TEST_SEAL;
    altered_seal[0] ^= 1;

    assert_eq!(
        client.try_verify(
            &Bytes::from_slice(&env, &altered_seal),
            &image_id,
            &journal_digest,
        ),
        Err(Ok(VerifierError::InvalidSelector))
    );
}

#[test]
fn test_fp_at_modulus_is_rejected_by_host() {
    let (env, client) = setup_test();
    let (_, image_id, journal_digest) = prepare_inputs(&env);
    let mut altered_seal = TEST_SEAL;
    let bn254_fp_modulus = [
        0x30, 0x64, 0x4e, 0x72, 0xe1, 0x31, 0xa0, 0x29, 0xb8, 0x50, 0x45, 0xb6, 0x81, 0x81, 0x58,
        0x5d, 0x97, 0x81, 0x6a, 0x91, 0x68, 0x71, 0xca, 0x8d, 0x3c, 0x20, 0x8c, 0x16, 0xd8, 0x7c,
        0xfd, 0x47,
    ];
    altered_seal[4..36].copy_from_slice(&bn254_fp_modulus);

    assert!(matches!(
        client.try_verify(
            &Bytes::from_slice(&env, &altered_seal),
            &image_id,
            &journal_digest,
        ),
        Err(Err(_))
    ));
}

#[test]
fn test_g1_outside_curve_is_rejected_by_host() {
    let (env, client) = setup_test();
    let (_, image_id, journal_digest) = prepare_inputs(&env);
    let mut altered_seal = TEST_SEAL;
    altered_seal[4..68].fill(0);
    altered_seal[35] = 1;
    altered_seal[67] = 1;

    assert!(matches!(
        client.try_verify(
            &Bytes::from_slice(&env, &altered_seal),
            &image_id,
            &journal_digest,
        ),
        Err(Err(_))
    ));
}

#[test]
fn test_g2_outside_curve_is_rejected_by_host() {
    let (env, client) = setup_test();
    let (_, image_id, journal_digest) = prepare_inputs(&env);
    let mut altered_seal = TEST_SEAL;
    altered_seal[68..196].fill(0);
    altered_seal[195] = 1;

    assert!(matches!(
        client.try_verify(
            &Bytes::from_slice(&env, &altered_seal),
            &image_id,
            &journal_digest,
        ),
        Err(Err(_))
    ));
}

#[test]
fn test_g1_identity_points_are_rejected() {
    let (env, client) = setup_test();
    let (_, image_id, journal_digest) = prepare_inputs(&env);

    for range in [4..68, 196..260] {
        let mut altered_seal = TEST_SEAL;
        altered_seal[range].fill(0);
        assert_eq!(
            client.try_verify(
                &Bytes::from_slice(&env, &altered_seal),
                &image_id,
                &journal_digest,
            ),
            Err(Ok(VerifierError::InvalidProof))
        );
    }
}

#[test]
fn test_g2_identity_point_is_rejected() {
    let (env, client) = setup_test();
    let (_, image_id, journal_digest) = prepare_inputs(&env);
    let mut altered_seal = TEST_SEAL;
    altered_seal[68..196].fill(0);

    assert_eq!(
        client.try_verify(
            &Bytes::from_slice(&env, &altered_seal),
            &image_id,
            &journal_digest,
        ),
        Err(Ok(VerifierError::InvalidProof))
    );
}

// ============================================================================
// BENCHMARKS - Gas Consumption Tracking
// ============================================================================

/// Prints full budget in a formatted way
fn print_budget(env: &Env, label: &str) {
    let budget = env.cost_estimate().budget();

    println!("\n========== BENCHMARK: {} ==========", label);
    budget.print();
    println!("==========================================\n");
}

#[test]
fn bench_verify() {
    let (env, client) = setup_test();
    let (seal, image_id, journal_digest) = prepare_inputs(&env);

    // Run verification
    assert_eq!(client.verify(&seal, &image_id, &journal_digest), ());

    // Print results
    print_budget(&env, "verify()");
}

#[test]
fn bench_verify_integrity() {
    let (env, client) = setup_test();
    let (seal, image_id, journal_digest) = prepare_inputs(&env);

    // Build receipt manually
    let claim = risc0_interface::ReceiptClaim::new(&env, image_id, journal_digest);
    let receipt = risc0_interface::Receipt {
        seal,
        claim_digest: claim.digest(&env),
    };

    // Run verification
    assert_eq!(client.verify_integrity(&receipt), ());

    // Print results
    print_budget(&env, "verify_integrity()");
}

#[test]
fn bench_receipt_claim_digest() {
    let (env, _client) = setup_test();
    let image_id = BytesN::from_array(&env, &TEST_IMAGE_ID);
    let journal_digest: BytesN<32> = env
        .crypto()
        .sha256(&Bytes::from_slice(&env, &TEST_JOURNAL))
        .into();

    // Build claim and compute digest
    let claim = risc0_interface::ReceiptClaim::new(&env, image_id, journal_digest);
    let _digest = claim.digest(&env);

    // Print results
    print_budget(&env, "ReceiptClaim::digest()");
}

#[test]
#[ignore = "requires a real Leash guest Groth16 envelope and image ID"]
fn verify_leash_guest_envelope() {
    let path = std::env::var_os("LEASH_GROTH16_EVIDENCE").expect("path to prover evidence");
    let bytes = std::fs::read(path).expect("read prover evidence");
    let evidence: serde_json::Value =
        serde_json::from_slice(&bytes).expect("parse prover evidence");
    assert_eq!(evidence["kind"], "groth16");

    let image_id = std::env::var("LEASH_EXPECTED_IMAGE_ID").expect("expected Leash guest image ID");
    assert_eq!(evidence["image_id"], image_id.as_str());
    let image_id: [u8; 32] = hex::decode(image_id).unwrap().try_into().unwrap();
    let journal = hex::decode(evidence["journal"].as_str().unwrap()).unwrap();
    let seal = hex::decode(evidence["seal"].as_str().unwrap()).unwrap();
    assert_eq!(journal.len(), 410);
    assert_eq!(seal.len(), 260);

    let (env, client) = setup_test();
    let digest = env.crypto().sha256(&Bytes::from_slice(&env, &journal));
    assert_eq!(
        evidence["journal_digest"],
        hex::encode(digest.to_array()).as_str(),
    );
    client.verify(
        &Bytes::from_slice(&env, &seal),
        &BytesN::from_array(&env, &image_id),
        &digest.into(),
    );

    let mut changed = journal;
    changed[0] ^= 1;
    let altered_digest = env.crypto().sha256(&Bytes::from_slice(&env, &changed));
    assert_eq!(
        client.try_verify(
            &Bytes::from_slice(&env, &seal),
            &BytesN::from_array(&env, &image_id),
            &altered_digest.into(),
        ),
        Err(Ok(VerifierError::InvalidProof)),
    );
}
