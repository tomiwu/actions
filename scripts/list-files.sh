#!/usr/bin/env bash
# Print the files of a git repository that match the given pathspecs: tracked and new files, not ignored files.
# Usage: list-files.sh <directory> <pathspec>...
set -euo pipefail
cd "$1"
shift
files="$(git ls-files --cached --others --exclude-standard --deduplicate -- "$@")"
while IFS= read -r file; do
  # A deleted file stays in the index until the commit.
  if [ -f "$file" ]; then printf '%s\n' "$file"; fi
done <<<"$files"
