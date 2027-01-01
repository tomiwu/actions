#!/usr/bin/env bash
# Makes the coverage report of a TypeScript project in the current directory.
# COVERAGE_COMMAND: the command. If it is empty, the script runs TEST_COMMAND with the option --coverage.
set -euo pipefail

command="${COVERAGE_COMMAND:-}"
if [ -z "$command" ]; then
  tests="${TEST_COMMAND:-npm run test}"
  tests="${tests%"${tests##*[![:space:]]}"}"
  # npm needs `--` before the options of a script. The other package managers do not.
  last=" ${tests##*[;&|$'\n']} "
  separator=''
  if [[ "$last" == *' npm '* && "$last" != *' -- '* ]]; then separator=' --'; fi
  command="$tests$separator --coverage"
fi
exec bash -eo pipefail -c "$command"
