#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/selftest-crap-rust.ts" "${1:?usage: selftest-crap-rust.sh directory}"
