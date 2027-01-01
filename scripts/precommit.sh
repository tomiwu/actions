#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."

printf '\n==> install\n'
npm ci --no-audit --no-fund

for check in actionlint zizmor shellcheck test crap; do
  printf '\n==> %s\n' "$check"
  bash "scripts/check-$check.sh"
done

printf '\nprecommit: all checks passed\n'
