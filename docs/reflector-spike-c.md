# Reflector Spike C

The chosen feed is Reflector Pulse on Stellar Testnet, contract
`CCYOZJCOPG34LLQQ7N24YXBM7LL62R7ONMZ3G6WZAAYPB5OYKOMJRN63`. Call
`lastprice(Asset::Other("XLM"))` against its USD base. The public RPC
interface reports version 7, 14 decimals and 300-second resolution.
[Reflector contract interface](https://github.com/reflector-network/reflector-contract#pulse-contract-interface)

An unsigned simulation at ledger 6186735 returned price
`11700666045645` at 02:45:00 UTC on 2026-12-11. The ledger closed at
02:48:46 UTC, making the quote 226 seconds old. The account uses this observed
price as its fixed owner-selected reference and checks each payment against
the current quote.

```sh
npm --prefix services/seller ci
node scripts/probe-reflector.mjs
```

The probe queries the feed and reports its price, actual ledger timestamp and
freshness. A new price tick during proving invalidates the journal’s old
snapshot, so the buyer needs a fresh proof before submitting.
