#!/bin/sh
set -eu

case "${LEASH_PROVER_SSH_TARGET:-}" in
    ""|-) echo "Set LEASH_PROVER_SSH_TARGET to the approved prover SSH host." >&2; exit 2 ;;
esac

if [ "$#" -eq 1 ] && [ "$1" = image-id ]; then
    exec ssh -T -o BatchMode=yes -- "$LEASH_PROVER_SSH_TARGET" \
        'exec "$HOME/.local/bin/leash-agent" image-id'
fi

if [ "$#" -ne 3 ] || [ "$1" != prove ] || [ "$2" != --input ] || [ "$3" != - ]; then
    echo "Expected: prove --input -" >&2
    exit 2
fi

exec ssh -T -o BatchMode=yes -- "$LEASH_PROVER_SSH_TARGET" \
    'export PATH="$HOME/.risc0/bin:$PATH" RISC0_DEV_MODE=0 RISC0_PROVER=ipc; exec "$HOME/.local/bin/leash-agent" prove --input -'
