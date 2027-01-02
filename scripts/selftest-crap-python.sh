#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/selftest-crap.ts" crap-python.py "${1:?usage: selftest-crap-python.sh directory [option]...}" "${@:2}"
