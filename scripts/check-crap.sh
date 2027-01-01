#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/crap.ts" --run-tests --root "${1:-.}" --threshold="${CRAP_THRESHOLD:-6}"
