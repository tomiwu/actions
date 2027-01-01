#!/usr/bin/env bash
set -euo pipefail
root="$(dirname "$0")/.."
# The host can run this script before it installs the project packages.
[[ -d "$root/node_modules/yaml" ]] || npm --prefix "$root" ci --ignore-scripts --no-audit --no-fund >&2
# Use the checkout of the caller.
unset GH_REPO
exec node "$root/scripts/protect-main.ts" "$@"
