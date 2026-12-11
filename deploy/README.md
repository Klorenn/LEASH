# Host Leash on a Linux VM

The public dashboard reads the deployed Stellar Testnet account. Caddy provides
HTTPS and routes the x402 endpoint to the seller. Docker Compose hosts both
services. The operator runs the buyer and Groth16 prover on the Linux x86_64
host with Docker.

## Start the public services

On the VM, point the DNS name for Leash at its public IP, open inbound TCP
ports 80 and 443, and install Docker with its Compose plugin. Check out the
repository, then run from its root.

```sh
cp deploy/.env.example deploy/.env
```

Set `LEASH_DOMAIN` in `deploy/.env` to the DNS name without a scheme or path.
The other defaults refer to the deployed demo account. Create the seller's
private key file once and preserve it across redeployments so saved offers
can still be redeemed.

```sh
(umask 077; set -C; printf 'LEASH_DELIVERY_KEY=%s\n' "$(openssl rand -hex 32)" > deploy/.env.seller)
docker compose --env-file deploy/.env -f deploy/compose.yml up -d --build
docker compose --env-file deploy/.env -f deploy/compose.yml ps
```

The delivery key authenticates seller offers. Store the Stellar agent signing
key separately in the buyer's private environment. The public dashboard is
read-only. For owner operations, run the dashboard on localhost in Testnet
mode and connect Freighter, as described in the [dashboard README](../apps/web/README.md).

## Verify the release

Run the smoke check from a checkout with Node.js 24. It fetches the dashboard's
contract snapshot and validates the seller's HTTP 402 offer. It sends no payment.

```sh
npm --prefix services/seller ci
node scripts/check-hosted-testnet.mjs https://YOUR_DOMAIN CD6NRNGZA7WSKOI3GVEMKH4FRHOWSY5C3GEAU2D4IQR62SZFDJMHJY6X
```

Before demonstrating a real payment, run the [Groth16 fixture check](../services/agent/README.md)
on the VM and compare its guest image ID to the [deployment record](../docs/testnet-evidence.md).
Fund the smart account with test USDC. Then configure and run the
[buyer](../services/seller/README.md) on the VM using the same public seller URL.
Keep the receipt file in a private directory for recovery. A completed payment
has a successful Stellar transaction hash and ledger and yields `delivered`
from the seller against that same transaction. The public demo dashboard shows
confirmed contract activity. The buyer is started by the operator.

## Render Free

The root `render.yaml` configures a single free web service. It serves the
dashboard and the seller on the same public origin and keeps administrative
writes disabled. Render generates the seller's delivery secret. The service
uses Render's assigned HTTPS URL in its x402 offers. The agent signing key
and Groth16 prover stay outside this public service.

After importing the repository as a Render Blueprint, run the hosted smoke
check above against its `onrender.com` URL.
