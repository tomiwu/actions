#!/usr/bin/env bash
set -euo pipefail

toolchain=${RUST_TOOLCHAIN:-}
if [[ $toolchain == -* || $toolchain =~ [[:space:]] || ${RUST_TARGETS:-} =~ (^|[[:space:]])- ]]; then
  echo "Invalid Rust toolchain or target." >&2
  exit 2
fi
if [[ -n $toolchain ]]; then export RUSTUP_TOOLCHAIN=$toolchain; fi
rustup toolchain install ${toolchain:+"$toolchain"} --profile minimal --no-self-update
rustup component add rustfmt clippy llvm-tools
read -r -d '' -a targets <<< "${RUST_TARGETS:-}" || true
if (( ${#targets[@]} > 0 )); then rustup target add "${targets[@]}"; fi
if [[ -n $toolchain && -n ${GITHUB_ENV:-} ]]; then echo "RUSTUP_TOOLCHAIN=$toolchain" >> "$GITHUB_ENV"; fi
