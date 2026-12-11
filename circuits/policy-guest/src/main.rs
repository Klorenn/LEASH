#![no_main]
#![no_std]

use leash_policy_core::{PolicyInput, evaluate};
use risc0_zkvm::guest::env;

risc0_zkvm::guest::entry!(main);

fn main() {
    let input: PolicyInput = env::read();
    let journal = evaluate(&input).expect("Leash policy rejected the input");
    env::commit_slice(&journal.encode());
}
