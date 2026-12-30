#!/usr/bin/env bash
# A doctor check never reads or changes a verification record.
set -euo pipefail
cd "$(git rev-parse --show-toplevel)"
case "${1:-}" in
  --doctor) exec bash tools/ci/container.sh "$@" ;;
  *) exec node tools/checks/ci-proof.ts "$@" ;;
esac
