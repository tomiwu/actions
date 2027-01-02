#!/usr/bin/env bash
# Blood uses Clang and lld to link programs. On macOS, the Xcode Command Line Tools supply the linker.
set -euo pipefail

if [[ $(uname -s) != Linux ]] || { command -v clang && command -v ld.lld; } > /dev/null; then exit 0; fi
root=()
if (( EUID != 0 )); then root=(sudo); fi
"${root[@]}" apt-get update
"${root[@]}" apt-get install -y --no-install-recommends clang lld
