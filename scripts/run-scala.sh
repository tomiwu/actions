#!/usr/bin/env bash
# Runs one task in the current directory: format, lint, test or coverage.
# The task coverage puts the data for crap-scala.sh in target/crap. It cleans the build first,
# because a compiler does not write the coverage data again for code that did not change.
set -euo pipefail
task=${1:?usage: run-scala.sh format|lint|test|coverage}
build_tool=${BUILD_TOOL:-scala-cli}

if [[ -n ${COMMAND:-} ]]; then exec bash -eo pipefail -c "$COMMAND"; fi

data="$PWD/target/crap"
options=()
if [[ -n ${SCALA_VERSION:-} ]]; then options=(--scala-version "$SCALA_VERSION"); fi
coverage=("-coverage-out:$data/coverage" "-sourceroot:$PWD")

scala_cli_coverage() {
  options+=(-O "${coverage[0]}" -O "${coverage[1]}")
  rm -rf "$data"
  scala-cli clean .
  scala-cli compile . "${options[@]}" -d "$data/classes"
  mkdir -p "$data"
  scala-cli compile . "${options[@]}" --print-class-path > "$data/classpath.txt"
  scala-cli test . "${options[@]}"
}

sbt_coverage() {
  log=$(mktemp)
  trap 'rm -f "$log"' EXIT
  rm -rf "$data"
  sbt -batch "; set ThisBuild / scalacOptions ++= Seq(\"${coverage[0]}\", \"${coverage[1]}\"); clean; test; export Test/fullClasspath" | tee "$log"
  mkdir -p "$data"
  if ! grep '^/' "$log" > "$data/classpath.txt"; then
    echo "run-scala: sbt did not show a classpath. For sbt 2, set a coverage command." >&2
    exit 2
  fi
}

mill_coverage() {
  local cache=${COURSIER_CACHE:-$HOME/.cache/coursier/v1}
  if [[ -z ${COURSIER_CACHE:-} && $OSTYPE == darwin* ]]; then cache="$HOME/Library/Caches/Coursier/v1"; fi
  rm -rf "$data"
  ./mill --ticker false clean
  ./mill --ticker false __.test
  mkdir -p "$data"
  ./mill --ticker false show __.runClasspath | sed -nE \
    -e 's/^ *"(q?ref:v[0-9]+:([0-9a-f]*:)+)?([/$].*)",?$/\3/' \
    -e "s#^[\$]COURSIER/#$cache/#; s#^[\$]WORKSPACE/#$PWD/#; s#^[\$]MILL_OUT/#$PWD/out/#" \
    -e '/^\//p' > "$data/classpath.txt"
}

case "$build_tool $task" in
  'scala-cli format') scala-cli fmt --check . ;;
  'scala-cli lint') scala-cli --power fix --check . ${options[@]+"${options[@]}"} ;;
  'scala-cli test') scala-cli test . ${options[@]+"${options[@]}"} ;;
  'scala-cli coverage') scala_cli_coverage ;;
  'sbt format') sbt -batch '; scalafmtCheckAll; scalafmtSbtCheck' ;;
  'sbt lint') sbt -batch 'scalafixAll --check' ;;
  'sbt test') sbt -batch test ;;
  'sbt coverage') sbt_coverage ;;
  'mill format') ./mill --ticker false mill.scalalib.scalafmt/checkFormatAll ;;
  'mill lint') ./mill --ticker false __.fix --check ;;
  'mill test') ./mill --ticker false __.test ;;
  'mill coverage') mill_coverage ;;
  *) echo "run-scala: unknown task or build tool: $task, $build_tool" >&2; exit 2 ;;
esac
