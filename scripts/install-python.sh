#!/usr/bin/env bash
# Installs the packages of the project. The next steps get the commands of its virtual environment on PATH.
set -euo pipefail

manager=${PACKAGE_MANAGER:-uv}
paths=()
case "$manager" in
  uv)
    if [[ -z ${UV_PYTHON:-} ]]; then unset UV_PYTHON; fi
    uv=$(bash "$(dirname "$0")/ensure-tool.sh" uv)
    paths=("$(dirname "$uv")")
    install='uv sync --locked' ;;
  pip)
    python3 -m venv .venv
    paths=("$PWD/.venv/bin")
    install='pip install -r requirements.txt' ;;
  *) echo "install-python: unknown package manager: $manager" >&2; exit 2 ;;
esac
export PATH="${paths[0]}:$PATH"
bash -eo pipefail -c "${INSTALL_COMMAND:-$install}"

if [[ $manager == uv ]]; then
  # In a uv workspace, the environment is not in the project directory.
  paths+=("$(uv run --no-sync python -c 'import sys; print(sys.prefix)')/bin")
  if [[ -n ${UV_PYTHON:-} && -n ${GITHUB_ENV:-} ]]; then echo "UV_PYTHON=$UV_PYTHON" >> "$GITHUB_ENV"; fi
fi
if [[ -n ${GITHUB_PATH:-} ]]; then printf '%s\n' "${paths[@]}" >> "$GITHUB_PATH"; fi
