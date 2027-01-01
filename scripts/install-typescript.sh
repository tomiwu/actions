#!/usr/bin/env bash
set -euo pipefail

manager=${PACKAGE_MANAGER:-npm}
case "$manager" in
  npm) install='npm ci' ;;
  pnpm|yarn)
    if command -v corepack >/dev/null; then corepack enable; fi
    install="$manager install --frozen-lockfile" ;;
  *) echo "install-typescript: unknown package manager: $manager" >&2; exit 2 ;;
esac
if [[ $manager == yarn && -z ${INSTALL_COMMAND:-} ]]; then
  version=$(yarn --version)
  if [[ $version != 1.* ]]; then install='yarn install --immutable'; fi
fi
exec bash -eo pipefail -c "${INSTALL_COMMAND:-$install}"
