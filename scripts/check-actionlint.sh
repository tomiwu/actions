#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/check-actionlint.ts" "${1:-.}"
