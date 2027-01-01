#!/usr/bin/env bash
set -euo pipefail

if command -v clang && { command -v ld.lld || [[ $OSTYPE == darwin* ]]; }; then exit; fi
sudo apt-get update
sudo apt-get install -y clang lld
