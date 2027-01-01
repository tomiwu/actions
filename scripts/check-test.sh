#!/usr/bin/env bash
# Run the type check and the unit tests of this repository, then the tests of the Sandcastle loop.
# It needs the npm packages of this repository (npm ci).
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm --prefix .sandcastle ci --no-audit --no-fund
npm --prefix .sandcastle run test:loop
