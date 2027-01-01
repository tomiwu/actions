#!/usr/bin/env bash
# Run the same checks as the five CI jobs, in the same order. Stop at the first failure.
set -euo pipefail
cd "$(dirname "$0")/.."

step() {
  printf '\n==> %s\n' "$1"
}

step "install"
npm ci --no-audit --no-fund

step "actionlint"
bash scripts/check-actionlint.sh

step "zizmor"
bash scripts/check-zizmor.sh

step "shellcheck"
bash scripts/check-shellcheck.sh

step "test"
bash scripts/check-test.sh

step "crap"
bash scripts/check-crap.sh

printf '\nprecommit: all checks passed\n'
