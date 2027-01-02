#!/usr/bin/env bash
set -euo pipefail
exec bash "$(dirname "$0")/run-with-tools.sh" "${1:?usage: run-swift.sh command}" swiftlint
