#!/bin/sh
set -eu

SCRIPT_DIR=$(CDPATH= cd -P "$(dirname "$0")" && pwd)
ROOT_DIR=$(CDPATH= cd -P "$SCRIPT_DIR/.." && pwd)
ARTIFACT=${1:-"$ROOT_DIR/target/wasm32v1-none/release/risc0_verifier.wasm"}
PUBLISHED="$ROOT_DIR/contracts/risc0-verifier/artifacts/risc0_verifier.wasm"
EXPECTED_SIZE=27078
EXPECTED_SHA256=84e58072ec2040933e95428d2fb29414bd17e6bdb55800a30bb9483fb7c72b32

if [ ! -f "$ARTIFACT" ]; then
    echo "missing WASM artifact: $ARTIFACT" >&2
    exit 1
fi
if [ ! -f "$PUBLISHED" ]; then
    echo "missing published WASM artifact: $PUBLISHED" >&2
    exit 1
fi

ACTUAL_SIZE=$(wc -c < "$ARTIFACT" | tr -d '[:space:]')
ACTUAL_SHA256=$(shasum -a 256 "$ARTIFACT" | awk '{print $1}')

if [ "$ACTUAL_SIZE" != "$EXPECTED_SIZE" ]; then
    echo "WASM size mismatch: expected $EXPECTED_SIZE, got $ACTUAL_SIZE" >&2
    exit 1
fi
if [ "$ACTUAL_SHA256" != "$EXPECTED_SHA256" ]; then
    echo "WASM SHA-256 mismatch: expected $EXPECTED_SHA256, got $ACTUAL_SHA256" >&2
    exit 1
fi

cmp "$ARTIFACT" "$PUBLISHED"
printf 'verified WASM: %s bytes, sha256 %s; published artifact is identical\n' \
    "$ACTUAL_SIZE" "$ACTUAL_SHA256"
