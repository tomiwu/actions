#!/usr/bin/env bash
set -euo pipefail
root=${1:?usage: selftest-crap-scala.sh directory}

expect() {
  local limit=$1 status=$2 failed=$3 code=0 report
  echo "threshold ${limit:-default}, expected exit code $status"
  report=$(bash "$(dirname "$0")/crap-scala.sh" --root="$root" --threshold="$limit") || code=$?
  echo "$report"
  [[ $code == "$status" ]]
  grep -Fxq "crap: 2 unit(s), $failed with a score of ${limit:-6} or more" <<< "$report"
}

expect '' 1 1
expect 6 1 1
expect 6.01 0 0
expect 4.01 1 1
expect 4 1 2
