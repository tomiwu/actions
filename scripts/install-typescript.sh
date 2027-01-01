#!/usr/bin/env bash
# Installs the packages of a TypeScript project in the current directory.
# PACKAGE_MANAGER: npm, pnpm or yarn. INSTALL_COMMAND: replaces the clean install.
# This is a shell script because the Node.js version of the caller can be too old to run TypeScript.
set -euo pipefail

manager="${PACKAGE_MANAGER:-npm}"
case "$manager" in
  npm) install='npm ci' ;;
  pnpm) install='pnpm install --frozen-lockfile' ;;
  yarn) install='yarn install --immutable' ;;
  *) echo "install-typescript: unknown package manager: $manager" >&2; exit 2 ;;
esac

# Corepack supplies the version from the field packageManager in package.json.
if [ "$manager" != npm ] && command -v corepack >/dev/null; then corepack enable; fi

if [ -n "${INSTALL_COMMAND:-}" ]; then
  install="$INSTALL_COMMAND"
elif [ "$manager" = yarn ] && [[ "$(yarn --version)" == 1.* ]]; then
  install='yarn install --frozen-lockfile'
fi
exec bash -eo pipefail -c "$install"
