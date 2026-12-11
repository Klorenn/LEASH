# Leash prover

The host embeds the ELF from `circuits/policy-guest`, validates the policy input,
runs the guest and checks the receipt against its built-in `IMAGE_ID`.

```sh
rzup install rust 1.97.0
rzup install r0vm 3.1.0
cargo build --locked --release -p leash-agent
target/release/leash-agent image-id
```

Run the built-in example with a real STARK receipt on ARM or x86_64:

```sh
RISC0_DEV_MODE=0 RISC0_PROVER=ipc target/release/leash-agent prove --stark
```

Generate Groth16 and verify the seal with a freshly built Soroban Wasm verifier
on Linux x86_64 with Docker:

```sh
scripts/prove-groth16.sh
scripts/prove-groth16.sh policy-input.json
```

For integration, the buyer streams `PolicyInput` JSON to
`leash-agent prove --input -`. The prover prints a JSON envelope with the
guest image ID, journal and seal. Compare the image ID to the deployed
account before submitting. The default fixture input is available through
`leash-agent demo-input`. The manual GitHub Actions workflow
**Verify Leash Groth16 guest** runs the fixture on an x86_64 runner and verifies
its seal before uploading the envelope.

A guest fixture checks proof compatibility. A live x402 payment requires
proving the actual challenge, policy, budget, nonce and current oracle snapshot
bound to the deployed account.

## Use a remote prover from macOS

An approved Linux x86_64 host with Docker can run the prover while the buyer,
seller and dashboard stay on the Mac. Run the fixture check on the prover
host, place the matching `target/release/leash-agent` in
`~/.local/bin/leash-agent`, and configure an SSH identity for that host.
Check the remote guest image ID against the deployed account before any
payment attempt.

```sh
export LEASH_PROVER_SSH_TARGET=leash-prover
scripts/prove-over-ssh.sh image-id
export LEASH_PROVER_BIN="$PWD/scripts/prove-over-ssh.sh"
npm --prefix services/seller run buyer:leash
```

The SSH adapter passes the policy input over stdin. The buyer and its Stellar
signing key stay local. The remote host sees the input it proves. GitHub
Actions is suitable for the standalone fixture check. Use a ready prover host
for a live purchase because the quote and challenge can expire while a CI
job waits or builds.

If the prover host and deployment host build different guest images, use
`LEASH_GUEST_BIN` to select the already approved RISC Zero program binary.
Run `leash-agent image-id` with the same setting before proving. The verifier
still checks the resulting proof against the account's registered image ID.
Keep build artifacts with local source paths out of public releases.
