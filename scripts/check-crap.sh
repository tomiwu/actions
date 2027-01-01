#!/usr/bin/env bash
# Run the CRAP check on the TypeScript units of a project: vitest with Istanbul coverage, then the scores.
# Usage: check-crap.sh [directory]
# CRAP_THRESHOLD sets the limit (default 6). CRAP_SOURCES sets the source directories (default "src scripts").
# It needs the npm packages of this repository (npm ci).
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
root="$(cd "${1:-.}" && pwd -P)"
read -r -a sources <<<"${CRAP_SOURCES:-src scripts}"

args=(--root "$root" --threshold "${CRAP_THRESHOLD:-6}")
include=()
for source in "${sources[@]}"; do
  args+=(--source "$source")
  include+=("--coverage.include=$source/**/*.{ts,mts,cts,tsx}")
done

# Remove the old report, so that the check never reads stale coverage.
rm -rf "$root/coverage"
files="$(node "$here/crap.ts" "${args[@]}" --list-files)"
if [ -n "$files" ]; then
  "$here/../node_modules/.bin/vitest" run --root "$root" \
    --coverage.enabled --coverage.provider=istanbul --coverage.reporter=json \
    --coverage.reportsDirectory="$root/coverage" "${include[@]}"
fi
node "$here/crap.ts" "${args[@]}"
