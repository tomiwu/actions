#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/crap-typescript.mts" --run-tests --allow-no-files --root "${1:-.}" --threshold="${CRAP_THRESHOLD:-6}"
