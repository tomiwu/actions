#!/usr/bin/env bash
set -euo pipefail

if [[ -n ${COVERAGE_COMMAND:-} ]]; then exec bash -eo pipefail -c "$COVERAGE_COMMAND"; fi

shopt -s extglob
tests=${TEST_COMMAND:-npm run test}
tests=${tests%%+([[:space:]])}
tests=${tests%;}
last=" ${tests##*[;&|$'\n']} "
if [[ $last =~ [[:space:]/]npm[[:space:]] && ! $last =~ [[:space:]]--[[:space:]] ]]; then
  tests+=' --'
fi
exec bash -eo pipefail -c "$tests --coverage"
