#!/usr/bin/env bash
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
[ "$#" -gt 0 ] || set -- .github

zizmor="$(bash "$here/ensure-tool.sh" zizmor)"
"$zizmor" --offline --no-progress --min-severity "${ZIZMOR_MIN_SEVERITY:-medium}" "$@"
