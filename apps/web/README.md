# Leash dashboard

Run from the repository root with Node.js 24.

```sh
npm --prefix apps/web ci
npm --prefix apps/web run build
npm --prefix apps/web run start
```

Open [http://127.0.0.1:4173](http://127.0.0.1:4173). Set `PORT` to change the port.

## Example mode

Without a contract ID, the dashboard shows example agents, policies, proofs and payments. The payments screen supports filters and filtered CSV export. The policy builder stores drafts in the current browser. Live Demo labels its five local scenarios as simulated.

Preview loading and empty states at `/?state=loading`, `/payments?state=loading`, and `/payments?state=empty`.

## Testnet mode

Set the public ID of the deployed Leash account and the RPC URL before starting the server.

```sh
LEASH_ACCOUNT_CONTRACT_ID=C… STELLAR_RPC_URL=https://soroban-testnet.stellar.org \
  npm --prefix apps/web run start
```

Testnet mode reads configuration, policy, spending, token balance and recent confirmed payment events. RPC errors appear in the dashboard. Select Stellar Testnet in Freighter to connect; owner operations use the connected owner to sign the simulated transaction and then poll its confirmation. The browser only handles the wallet address and the signed transaction envelope. The dashboard displays confirmed payment events and links to the Testnet explorer. Use the separate buyer command for proof generation, payment and delivery of the x402 resource.
