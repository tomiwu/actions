#!/usr/bin/env bash
set -euo pipefail
task=${1:?usage: run-scala.sh format|lint|test|coverage}
if [[ -n ${COMMAND:-} ]]; then exec bash -eo pipefail -c "$COMMAND"; fi
exec node "$(dirname "$0")/run-scala.ts" "$task"
