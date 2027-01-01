#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
npm test
npm --prefix .sandcastle ci --no-audit --no-fund
npm --prefix .sandcastle run test:loop
