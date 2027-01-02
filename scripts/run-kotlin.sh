#!/usr/bin/env bash
set -euo pipefail
exec bash "$(dirname "$0")/run-with-tools.sh" "${1:?usage: run-kotlin.sh command}" ktlint detekt
