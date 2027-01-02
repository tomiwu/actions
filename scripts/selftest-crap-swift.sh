#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/selftest-crap.ts" crap-swift.sh "${1:?usage: selftest-crap-swift.sh directory [option]...}" "${@:2}"
