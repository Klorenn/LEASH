# Stellar Testnet deployment

Deployment confirmed on 2026-12-11 UTC. Network passphrase `Test SDF Network ; September 2015`, protocol 30.

| Artifact | Testnet contract | SHA-256 of deployed Wasm |
|---|---|---|
| RISC Zero 3.1 verifier | [CADY6RTV23LNCW5X3TBNCB76BISFBSHDO5CNB4627L27KNUK3LWOYVX4](https://stellar.expert/explorer/testnet/contract/CADY6RTV23LNCW5X3TBNCB76BISFBSHDO5CNB4627L27KNUK3LWOYVX4) | `84e58072ec2040933e95428d2fb29414bd17e6bdb55800a30bb9483fb7c72b32` |
| Leash account | [CD6NRNGZA7WSKOI3GVEMKH4FRHOWSY5C3GEAU2D4IQR62SZFDJMHJY6X](https://stellar.expert/explorer/testnet/contract/CD6NRNGZA7WSKOI3GVEMKH4FRHOWSY5C3GEAU2D4IQR62SZFDJMHJY6X) | `636c8fce9101c6ebb79bedda12194ba161c00c2ce40bab29b341181a436b990b` |

- Verifier upload and deployment. [Upload](https://stellar.expert/explorer/testnet/tx/77f11a56fe4b38439a1988ee096a0fff474e930cce43cc1c15a48687472915bf), [deploy](https://stellar.expert/explorer/testnet/tx/cb926b67c2f80e789638fba62a4b3787dcf55f3762d38d1e5cbae7787e2ad5a1)
- Account Wasm uploaded at ledger 6186805 and deployed at ledger 6186806. [Upload](https://stellar.expert/explorer/testnet/tx/17de5e5d39f9dd0c9ee2b92c187b9d2765c00b87e2aa1444daaa8cd8c72f6d3d), [deploy](https://stellar.expert/explorer/testnet/tx/15a90721fa7c03d89335411b5d4956db49d153898add8a29e32cba8b73264c06)
- The deployed verifier accepted the upstream RISC Zero 3.1 fixture at ledger 6186820. A simulation at ledger 6186819 rejected the same seal with an altered journal digest. The positive simulation reported 34,302,956 instructions, 2 read-only entries, 0 write entries and a 17,210 stroop minimum resource fee. [Confirmed verification](https://stellar.expert/explorer/testnet/tx/ec44db2e7c3347f72d2907718ff892380b285d3a4ecc7e6c5981d6dca0464b71)

## Active policy

- Owner `GAMVRP655JP2ZWNORBLL5JOPNHJHVPKLWRGCIZTROPND76VQSBCKMRM4`
- Agent `GDTZG7JSMWW5YR7PSQE2BX5VKUL2EMIBT76TZSGWLOVKPAEK4ZYKPI3A`
- Approved recipient `GAP6PPP4J7SGAJB6GRJFJIPA4M7GJ5DRA6UM24ALCRRUU62ESLTJHWCQ`
- Asset `CBIELTK6YBZJU5UP2WWQEUCYKLPU6AUNZ2BQ4WWFEIE3USCIHMXQDAMA` (USDC SAC)
- Daily limit of 50 USDC, with a fixed reference price of `11700666045645` in the 14-decimal scale of [Reflector Pulse XLM/USD](reflector-spike-c.md). Maximum drop is 1000 bps and maximum quote age is 360 seconds.
- Leash guest image ID `af0b929ffb8d09c96c35e359c21361b6bb52c1fc0e332996220a8b2d015c9270`

The confirmed verification used the upstream guest. The Leash guest has a verified local STARK receipt. The Leash Groth16 seal, a USDC payment from the smart account and x402 delivery against that payment still need end-to-end evidence.

## Reproduce

Use Node.js 24 and the Stellar CLI. Install the dashboard dependencies to run the SDK-based [scripts](../scripts/README.md). The read-only proof simulation uses public Testnet RPC. Add `--send` to submit the fixture verification with a funded Testnet identity.

```sh
node scripts/verify-testnet-verifier.mjs CADY6RTV23LNCW5X3TBNCB76BISFBSHDO5CNB4627L27KNUK3LWOYVX4 demo
LEASH_ACCOUNT_CONTRACT_ID=CD6NRNGZA7WSKOI3GVEMKH4FRHOWSY5C3GEAU2D4IQR62SZFDJMHJY6X npm --prefix apps/web run start
```

## Owner controls and dashboard

The dashboard API read policy v1, zero USDC balance, zero spending and no
payment events at ledger 6186822. The API prepared, submitted and polled the
following owner operations. For this check, the local Stellar CLI signed the
same XDR the dashboard sends to Freighter.

- Paused at ledger 6186840. [Pause](https://stellar.expert/explorer/testnet/tx/cae69c80fde7829ae2880abbccf9ef3e23a7963033cd226c835e780bde239e11)
- Resumed at ledger 6186841. The account was confirmed active afterward. [Resume](https://stellar.expert/explorer/testnet/tx/4df78c7a3228ad8367a135471d50b3d61a55501f4e883794d2c9aca2fc75a111)

## Rejection and live buyer checks

At ledger 6186876, unsigned simulations against the deployed account rejected
an unapproved recipient (code 14), spending above the daily limit (code 7) and
an expired challenge (code 6). These calls stop before proof verification.
Repeat the checks using `scripts/simulate-testnet-rejections.mjs` with the
public account and agent addresses above.

The local seller issued an x402 offer for the deployed account. The buyer
queried the live policy, spending and Reflector quote and generated a local
STARK for the offer. It stopped before transaction submission when the
prover returned a STARK instead of the required Groth16 seal. Chrome rendered
all six dashboard sections with live Testnet data.

## Smart account funding

The agent's Testnet payer received 20 test USDC from the faucet. The payer
transferred 1 test USDC into the smart account at ledger 6193540.
[Confirmed funding transaction](https://stellar.expert/explorer/testnet/tx/060e77cafcca6dd74f30c715f55a79434208d763bf889fddc447c475e0afcb97)

This transaction funds the account. Paid x402 content delivery requires a
separate `execute_payment` transaction using a Groth16 seal for the Leash guest.

## Leash guest verification

[GitHub Actions](https://github.com/Klorenn/LEASH/actions/runs/48780605946)
generated a 260-byte Groth16 seal for Leash guest image
`ee179e9050d9b91e060b6d40a288d021de59566a5d38530a14492819c690fe3b`.
At ledger 6193797, the deployed verifier accepted the proof in simulation
and rejected an altered journal with contract error 0. The simulation
reported 34,302,956 instructions. The deployed smart account still pins the
different guest image listed above. This verification does not spend funds.

## First x402 payment with Noir

The separately deployed [Noir account](https://stellar.expert/explorer/testnet/contract/CCZ3ZF2CVVIZEC25PEVLZPR2W3ENG3VRLMXITFCJ7M5SKSQ5VIMSVG3I)
pins the SHA-256 of the verifier key,
`d5eb4c761f1874ff5a84590ab13f4f1c048845ca098d31ff020f2e456f2aa590`.
It was deployed at ledger 6195235 and funded with 0.01 test USDC at ledger
6195239. [Deployment](https://stellar.expert/explorer/testnet/tx/920859414828e4953bede57cf111133e0bac41e5e94d494c8af7fd881a7355fe)
and [funding](https://stellar.expert/explorer/testnet/tx/5ed231dafd5a2b3b8fdb189df35c11eebe45e5df24ecc25e756659454f14f233).

A local seller issued the x402 challenge. The buyer created a Noir proof,
paid 0.001 test USDC and received HTTP 200 with a successful
`PAYMENT-RESPONSE` for the same transaction. Resuming with the saved receipt
returned the same delivery and transaction hash. The payment confirmed on
Stellar Testnet at ledger 6195254. [Confirmed payment](https://stellar.expert/explorer/testnet/tx/2f42d3ab955e225e46695af6c6168a62e510f77a347730c593dc9ec6a07f26ac)

The signed transaction measured 17,492 bytes and budgeted 98,966,323
instructions. The account balance was 0.009 USDC after receipt recovery.
Simulating the same payment invocation with a fresh transaction sequence
returned contract error 15 (`NonceUsed`).

Build the account with `stellar contract build --locked --package leash-account --features noir`.
Install the prover with `npm --prefix circuits/policy-noir ci`, point the buyer
at the active seller and account, and set `LEASH_PROVER_MODE=noir` to select the
Node prover. In this build the `image_id` field carries the verification-key digest.

Render Free then served a new challenge for the Noir account. The buyer paid
another 0.001 test USDC at ledger 6195352. Render returned the resource
with HTTP 200 and recovered it from the same receipt on retry. The public
dashboard listed both payment hashes and 0.008 USDC remaining. The buyer
and its signing key ran locally for these tests.
[Public seller payment](https://stellar.expert/explorer/testnet/tx/59a046065d4550d65b5bf81b7002038046a3bc072da13f1c5862cf11d8cb1e9f)
