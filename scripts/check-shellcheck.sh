#!/usr/bin/env bash
# Run shellcheck on all *.sh files of a git repository.
# Usage: check-shellcheck.sh [directory]
# SHELLCHECK_SEVERITY sets the lowest level that fails. Default: style (all findings).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
cd "${1:-.}"

shellcheck="$(bash "$here/ensure-tool.sh" shellcheck)"
list="$(bash "$here/list-files.sh" . '*.sh')"
if [ -z "$list" ]; then
  echo "shellcheck: no *.sh files"
  exit 0
fi
files=()
while IFS= read -r file; do files+=("$file"); done <<<"$list"
"$shellcheck" --external-sources --severity="${SHELLCHECK_SEVERITY:-style}" -- "${files[@]}"
echo "shellcheck: ${#files[@]} file(s)"
