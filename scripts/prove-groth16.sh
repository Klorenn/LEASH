#!/bin/sh
set -eu

if [ "$#" -gt 1 ]; then
    echo "Usage: scripts/prove-groth16.sh [policy-input.json|-]" >&2
    exit 2
fi
if [ "$(uname -m)" != x86_64 ]; then
    echo "RISC Zero Groth16 requires an x86_64 Linux runner with Docker." >&2
    exit 1
fi
if ! docker info >/dev/null; then
    echo "Start Docker before running the Groth16 prover." >&2
    exit 1
fi

SCRIPT_DIR=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
ROOT_DIR=$(CDPATH= cd -P "$SCRIPT_DIR/.." && pwd)
if [ "$#" -eq 1 ] && [ "$1" != "-" ]; then
    case "$1" in
        /*) : ;;
        *) set -- "$PWD/$1" ;;
    esac
fi
cd "$ROOT_DIR"
CARGO_TARGET_DIR=${CARGO_TARGET_DIR:-"$ROOT_DIR/target"}
case "$CARGO_TARGET_DIR" in
    /*) : ;;
    *) CARGO_TARGET_DIR="$ROOT_DIR/$CARGO_TARGET_DIR" ;;
esac
export CARGO_TARGET_DIR
export RISC0_BUILD_LOCKED=1
export RISC0_DEV_MODE=0
export RISC0_PROVER=ipc
unset RISC0_SKIP_BUILD

cargo build --locked --release -p leash-agent
cargo build --locked --release --target wasm32v1-none -p risc0-verifier
prover="$CARGO_TARGET_DIR/release/leash-agent"
evidence=$(mktemp "${TMPDIR:-/tmp}/leash-groth16.XXXXXX")
trap 'rm -f "$evidence"' EXIT
trap 'exit 1' HUP INT TERM
start=$(date +%s)
if [ "$#" -eq 1 ]; then
    "$prover" prove --input "$1" > "$evidence"
else
    "$prover" prove > "$evidence"
fi
printf 'Proof generation took %s seconds (guest execution, STARK and Groth16)\n' \
    "$(( $(date +%s) - start ))" >&2
LEASH_GROTH16_EVIDENCE="$evidence" \
    LEASH_EXPECTED_IMAGE_ID=$("$prover" image-id) \
    LEASH_VERIFIER_TEST_WASM="$CARGO_TARGET_DIR/wasm32v1-none/release/risc0_verifier.wasm" \
    cargo test --locked -p risc0-verifier verify_leash_guest_envelope -- --ignored >&2

cat "$evidence"
