#!/usr/bin/env bash
# Run actionlint on all workflows and composite actions of a git repository.
# Usage: check-actionlint.sh [directory]
# It needs the npm packages of this repository (npm ci).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "${1:-.}"

actionlint="$(bash "$here/ensure-tool.sh" actionlint)"
shellcheck="$(bash "$here/ensure-tool.sh" shellcheck)"
# Do not use pyflakes: its version is not pinned.
lint=("$actionlint" -shellcheck "$shellcheck" -pyflakes "")

workflows="$(bash "$here/list-files.sh" . '.github/workflows/*.yml' '.github/workflows/*.yaml')"
actions="$(bash "$here/list-files.sh" . action.yml action.yaml '*/action.yml' '*/action.yaml')"
status=0 workflow_count=0 action_count=0

while IFS= read -r file; do
  [ -n "$file" ] || continue
  workflow_count=$((workflow_count + 1))
  "${lint[@]}" "$file" || status=1
done <<<"$workflows"

while IFS= read -r file; do
  [ -n "$file" ] || continue
  grep -qE "^[[:space:]]+using:[[:space:]]*[\"']?composite" "$file" || continue
  action_count=$((action_count + 1))
  # actionlint cannot read an action file. The line numbers in a message are those of the converted workflow.
  workflow="$(node "$here/composite-to-workflow.ts" <"$file")"
  "${lint[@]}" -stdin-filename "$file" - <<<"$workflow" || status=1
done <<<"$actions"

echo "actionlint: $workflow_count workflow(s), $action_count composite action(s)"
exit "$status"
