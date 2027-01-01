#!/usr/bin/env bash
set -euo pipefail
# Do not change the directory. The default repository is the checkout of the caller.
root="$(dirname "$0")/.."
# The host can run this script before it installs the project packages. Keep stdout for the result.
[[ -d "$root/node_modules/yaml" ]] || npm --prefix "$root" ci --ignore-scripts --no-audit --no-fund >&2
exec node "$root/scripts/protect-main.ts" "$@"
