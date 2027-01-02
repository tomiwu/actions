#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/selftest-crap.ts" crap-rust.sh "${1:?usage: selftest-crap-rust.sh directory}"
