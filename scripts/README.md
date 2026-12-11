# Scripts

Run from the repository root. The Node scripts use the pinned Stellar SDK installed by `npm --prefix apps/web ci` or `npm --prefix services/seller ci`, as specified below.

| Script | Purpose |
|---|---|
| `verify-verifier-artifact.sh` | Checks the locked release Wasm against the packaged verifier by size, hash and bytes. |
| `prove-groth16.sh [policy-input.json\|-]` | Builds the Leash prover and verifier and verifies a fresh Groth16 seal. Requires Linux x86_64 with Docker. |
| `probe-reflector.mjs` | Checks the public Testnet Pulse XLM/USD quote, scale, resolution and age. Uses seller dependencies. |
| `check-testnet-funding.mjs` | Reads the payer and recipient balances from Horizon and reports public addresses only. Uses seller dependencies and the local seller environment. |
| `deploy-testnet-account.mjs` | Deploys a release build of the Leash account using a Testnet Stellar CLI identity. Compares the selected verifier Wasm with the packaged artifact. Uses dashboard dependencies. |
| `verify-testnet-verifier.mjs` | Simulates acceptance and rejection with the upstream RISC Zero fixture. With `--send`, also confirms the valid fixture in a Testnet transaction. Uses dashboard dependencies. |

See [Testnet evidence](../docs/testnet-evidence.md) for network, public IDs and transaction hashes.
