#!/usr/bin/env bash
# Runs the real crap4s on a project with units that have the scores 4 and 6.
# A score that is equal to the threshold must fail.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root=${1:?usage: selftest-crap-scala.sh directory}

expect() {
  local code=0
  echo "threshold ${2:-default}, expected exit code $1"
  bash "$here/crap-scala.sh" --root="$root" --threshold="$2" || code=$?
  if [[ $code != "$1" ]]; then echo "the exit code is $code" >&2; exit 1; fi
}

expect 1 ''
expect 1 6
expect 0 6.01
expect 1 4
