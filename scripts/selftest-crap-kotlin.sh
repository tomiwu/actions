#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/selftest-crap.ts" crap-kotlin.sh "${1:?usage: selftest-crap-kotlin.sh directory [option]...}" "${@:2}"
