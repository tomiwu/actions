#!/usr/bin/env bash
set -euo pipefail

if [[ -n ${RUST_TOOLCHAIN:-} ]]; then
  # The variable has priority over the file rust-toolchain.toml.
  export RUSTUP_TOOLCHAIN=$RUST_TOOLCHAIN
  echo "RUSTUP_TOOLCHAIN=$RUST_TOOLCHAIN" >> "${GITHUB_ENV:-/dev/null}"
fi
rustup toolchain install ${RUST_TOOLCHAIN:+"$RUST_TOOLCHAIN"} --profile minimal --no-self-update
rustup component add rustfmt clippy llvm-tools

read -r -d '' -a targets <<< "${RUST_TARGETS:-}" || true
if (( ${#targets[@]} > 0 )); then rustup target add "${targets[@]}"; fi
