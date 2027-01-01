#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
# The host can run this script before it installs the project packages.
[[ -d node_modules/yaml ]] || npm ci --ignore-scripts --no-audit --no-fund

export PROTECT_CHECKS="${PROTECT_CHECKS-actionlint zizmor shellcheck test crap}"
exec node scripts/protect-main.ts <<'YAML'
required_status_checks: { strict: true }
enforce_admins: true
required_pull_request_reviews: { required_approving_review_count: 0 }
restrictions: null
allow_force_pushes: false
allow_deletions: false
YAML
