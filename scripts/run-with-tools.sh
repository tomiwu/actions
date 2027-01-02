#!/usr/bin/env bash
# Runs a command. If the command starts one of the tools, the script puts the pinned version on PATH.
set -euo pipefail
command=${1:?usage: run-with-tools.sh command tool...}

start=$'(^|[;&|(\n])[[:space:]]*'
end='([[:space:];&|)]|$)'
for tool in "${@:2}"; do
  if [[ $command =~ $start$tool$end ]]; then
    path=$(bash "$(dirname "$0")/ensure-tool.sh" "$tool")
    PATH=$(dirname "$path"):$PATH
  fi
done
exec bash -eo pipefail -c "$command"
