#!/usr/bin/env bash
set -euo pipefail
ensure="$(dirname "$0")/ensure-tool.sh"

case "${BUILD_TOOL:-scala-cli}" in
  scala-cli) tool=$(bash "$ensure" scala-cli) ;;
  sbt) tool=$(command -v sbt || bash "$ensure" sbt) ;;
  mill) exit 0 ;; # The project has the launcher ./mill.
  *) echo "install-scala: unknown build tool: $BUILD_TOOL" >&2; exit 2 ;;
esac
dirname "$tool" | tee -a "${GITHUB_PATH:-/dev/null}"
