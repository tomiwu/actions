#!/usr/bin/env bash
# Run zizmor on workflows, actions and the Dependabot configuration.
# Usage: check-zizmor.sh [path]...   Default path: .github
# ZIZMOR_MIN_SEVERITY sets the lowest level that fails. Default: medium.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
[ "$#" -gt 0 ] || set -- .github

zizmor="$(bash "$here/ensure-tool.sh" zizmor)"
# Offline: the result does not depend on a token or on the network.
"$zizmor" --offline --no-progress --min-severity "${ZIZMOR_MIN_SEVERITY:-medium}" "$@"
