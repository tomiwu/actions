#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/selftest-crap-blood.ts" "${1:?usage: selftest-crap-blood.sh directory}"
