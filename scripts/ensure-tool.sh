#!/usr/bin/env bash
set -euo pipefail
exec node "$(dirname "$0")/../src/tools.ts" "${1:?usage: ensure-tool.sh actionlint|zizmor|shellcheck}"
