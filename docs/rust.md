# Rust

This document tells you how to use the Rust CI workflow, the setup action and the CRAP action.
The coverage tool is [cargo-llvm-cov](https://github.com/taiki-e/cargo-llvm-cov). The CRAP tool is [cargo-crap](https://github.com/minikin/cargo-crap).

## Reusable workflow

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/rust-ci.yml@v1
    with:
      working-directory: .
      crap-threshold: 6
```

The jobs are `format`, `lint`, `test`, `build` and `crap`.
Each job installs the Rust toolchain, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `rust-toolchain` | `"1.101.0"` | Rust toolchain. It has priority over `rust-toolchain.toml`. Empty: toolchain of the project. |
| `targets` | empty | Compilation targets to install, with a space between each target. |
| `format-command` | `cargo fmt --check` | Command of the job `format`. |
| `lint-command` | `cargo clippy --all-targets -- -D warnings` | Command of the job `lint`. |
| `test-command` | `cargo test` | Command of the job `test`. |
| `build-command` | `cargo build --release` | Command of the job `build`. |
| `coverage-command` | empty | Command that writes the LCOV report in the job `crap`. See [Coverage](#coverage). |
| `extra-setup-command` | empty | Command that runs after the setup in each job. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `artifact-name` | `rust-build` | Name of the workflow artifact with the build output. |
| `artifact-path` | empty | Files that the job `build` uploads. Empty: no upload. See [Artifact](#artifact). |
| `crap-threshold` | `6` | CRAP limit. A unit fails when its score is equal to or more than the limit. |
| `crap-command` | empty | Command that replaces the shared CRAP script. It gets the limit in the variable `CRAP_THRESHOLD`. |
| `crap-coverage-file` | empty | LCOV report, relative to the project directory. Empty: `target/crap/lcov.info`. |
| `cargo-llvm-cov-version` | `"0.9.4"` | cargo-llvm-cov version. |
| `cargo-llvm-cov-sha256` | empty | Checksum of the cargo-llvm-cov release file. See [Tool versions](#tool-versions). |
| `cargo-crap-version` | `"0.13.0"` | cargo-crap version. |
| `cargo-crap-sha256` | empty | Checksum of the cargo-crap release file. See [Tool versions](#tool-versions). |
| `run-format` | `true` | Run the job `format`. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-build` | `true` | Run the job `build`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label of each job. The runner must have `rustup`. |
| `timeout-minutes` | `20` | Time limit of each job. |

A command can have more than one line. It runs in `bash` and stops at the first error.
If you change `test-command`, examine `coverage-command` also. The default coverage command does not use `test-command`.

### Artifact

If `artifact-path` is not empty, the job `build` uploads the files after the build. An example for a firmware image:

```yaml
with:
  working-directory: firmware
  targets: thumbv7em-none-eabihf
  build-command: cargo build --release --target thumbv7em-none-eabihf
  artifact-name: firmware
  artifact-path: firmware/target/thumbv7em-none-eabihf/release/app
```

- The path is relative to the **root of the repository**, not to `working-directory`.
- It can have more than one line and glob patterns, as in `actions/upload-artifact`.
- The job fails when no file agrees with the path.
- In one workflow run, each call needs a different `artifact-name`.

### Tool versions

The scripts know the SHA-256 of the default version of cargo-llvm-cov and cargo-crap.
For a different version, set the version input and the checksum input.
The release page on GitHub shows the checksum of each file.
A Linux x64 runner uses `cargo-llvm-cov-x86_64-unknown-linux-gnu.tar.gz` and `cargo-crap-x86_64-unknown-linux-gnu.tar.gz`.

## Setup action

```yaml
- uses: tomiwu/actions/rust/setup@v1
  with:
    rust-toolchain: "1.101.0"
```

The inputs are `rust-toolchain`, `targets` and `working-directory`. They have the same meaning as in the workflow.
The action installs the components rustfmt, clippy and llvm-tools.
It sets the variable `RUSTUP_TOOLCHAIN` for the subsequent steps, unless `rust-toolchain` is empty.

## CRAP action

Use this action after the setup action.

```yaml
- uses: tomiwu/actions/rust/crap@v1
  with:
    crap-threshold: 6
```

The inputs have the same names, defaults and meanings as in the workflow.
`node-version` (default `"24"`) selects the Node.js version for the shared CRAP script. It must be 24 or later.

### Coverage

The default coverage command runs the tests of the full workspace:

```bash
cargo llvm-cov --workspace --lcov --output-path "$LCOV_FILE"
```

Your own command must write an LCOV report to the file in the variable `LCOV_FILE`.
To use an existing report, set `coverage-command: "true"` and `crap-coverage-file`.
Add `target/` to `.gitignore`.

### Result

The check scores each function with a body in each package of the workspace.
It does not score test code, `tests/`, `benches/` and `examples/`.
Each `if`, `for`, `while`, `loop`, `match` arm, `&&`, `||` and `?` adds 1 to the complexity.

A function that is not in the coverage report counts as not covered.
For example, this occurs when a feature is off. Add `--all-features` to the coverage command if it is necessary.

| Exit code | Meaning |
| --- | --- |
| 0 | All scores are below the limit. |
| 1 | A score is equal to or more than the limit, or there are no units. |
| 2 | The check cannot run, for example because a test failed or there is no coverage report. |

cargo-crap fails only when a score is **above** its own threshold.
Thus the script reads the JSON report and compares each score with `crap-threshold`. A score that is equal to the limit fails.

cargo-crap reads the file `.cargo-crap.toml` of the project. Its `exclude`, `allow` and `try-weight` settings have an effect.
Its `threshold`, `fail-above`, `missing`, `min` and `top` settings have no effect on the result.

## Local gate

The same script runs outside GitHub Actions. It needs `rustup` and Node.js 24 or later. It needs no npm packages.

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
RUST_TOOLCHAIN=1.101.0 bash ../actions/scripts/install-rust.sh
export RUSTUP_TOOLCHAIN=1.101.0
cargo fmt --check
cargo clippy --all-targets -- -D warnings
cargo test
cargo build --release
bash ../actions/scripts/crap-rust.sh --threshold 6
```

`install-rust.sh` reads the variables `RUST_TOOLCHAIN` and `RUST_TARGETS`.

| Option of `crap-rust.sh` | Default | Meaning |
| --- | --- | --- |
| `--threshold` | `6` | CRAP limit. |
| `--root` | `.` | Project directory. |
| `--coverage-command` | `cargo llvm-cov` for the full workspace | Command that writes the LCOV report. |
| `--lcov` | `target/crap/lcov.info` | LCOV report, relative to the project directory. |

The variables `CARGO_LLVM_COV_VERSION`, `CARGO_LLVM_COV_SHA256`, `CARGO_CRAP_VERSION` and `CARGO_CRAP_SHA256` select different tool releases.
