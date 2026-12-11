# Third-party notices

## Nethermind `stellar-risc0-verifier`

The RISC Zero receipt interface, Groth16 BN254 verifier, verification-key build
script and build utilities in `contracts/interface`, `contracts/risc0-verifier`
and `tools/build-utils` are derived from:

- Repository: https://github.com/NethermindEth/stellar-risc0-verifier
- Source commit: `e8ff6ea202db195352c0141ecc533ff649393fe4`
- License: Apache License 2.0 (see `LICENSE` and
  `contracts/risc0-verifier/LICENSE`).

Leash copies only the receipt interface, stateless Groth16 verifier and its
build-time utilities; the upstream router, timelock, emergency-stop and mock
verifier are not included. Tests and packaging have been adapted for Leash.
The upstream valid proof fixture is documented in
`contracts/risc0-verifier/fixtures/README.md`.

This code has **not** been audited as part of Leash, and no security audit is
claimed for either this integration or the upstream source.
