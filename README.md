# tomiwu/actions

One common GitHub Actions repository for all projects of the owner.
It holds reusable workflows (`workflow_call`) and composite actions for each language.
The projects call these workflows. They do not copy them.

This repository is public. The licence is MIT (see [LICENSE](LICENSE)).

## Status

The repository is in setup. The workflows and actions come from the issues of this repository.
Available: [TypeScript](docs/typescript.md), [Scala](docs/scala.md), [Rust](docs/rust.md), [Blood](docs/blood.md), [Kotlin](docs/kotlin.md), [Swift](docs/swift.md), [Python](docs/python.md), [Dependabot auto-merge](docs/dependabot-auto-merge.md), [release](docs/release.md)
and the [Sandcastle stale-work check](docs/stale-work.md).
The first release is `v1.0.0`. Until that release, do not call this repository from a project.

## What is shared

| Area | Shared part |
| --- | --- |
| CI per language | TypeScript, Scala, Rust, Blood, Kotlin, Swift, Python |
| Setup per language | Composite actions, for example `tomiwu/actions/typescript/setup@v1` |
| CRAP gate | One CRAP script per language. The limit is an input `crap-threshold`. The default is 6. |
| Dependabot auto-merge | Patch and minor updates merge on green. Major updates get a label and wait. |
| Release | A tag `v*` makes `SHA256SUMS` and a GitHub Release with generated notes. |
| Branch protection | [A script](docs/protect-main.md) sets the protection of `main` from parameters. |
| Sandcastle stale-work check | A daily workflow opens one alert issue for stale work. It never restarts anything. |

## How to call

A caller repository writes a short workflow. All behaviour comes from inputs.

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]
permissions:
  contents: read
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/typescript-ci.yml@v1
    with:
      working-directory: .
      node-version: "24"
      crap-threshold: 6
  gate:
    needs: [ci]
    if: always()
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - name: Fail unless every needed job succeeded
        env:
          RESULTS: ${{ join(needs.*.result, ' ') }}
        run: '[[ "$RESULTS" =~ ^success( success)*$ ]]'
```

A composite action is called as a step:

```yaml
- uses: tomiwu/actions/typescript/setup@v1
  with:
    node-version: "24"
```

Branch protection and the Sandcastle loop require only `gate`.
See [docs/gate-job.md](docs/gate-job.md) to add jobs, change branch protection or set up a local gate.

## Versioning

- Each release has a semantic version tag `vX.Y.Z`.
- The tag `v1` moves to the newest compatible release.
- Callers pin `@v1`.
- A breaking change makes `v2`.
- Each caller adds the Dependabot ecosystem `github-actions`. Dependabot then proposes a pull request for a new major version.
- Third-party actions in this repository are pinned by full commit SHA. Dependabot updates them.

## Local gate

Each check is one script in this repository.
The composite action runs the script in GitHub Actions.
A private repository with a local merge gate runs the same script at the same tag in its Sandcastle container.
See [docs/typescript.md](docs/typescript.md#local-gate) for the TypeScript CRAP script
and [docs/scala.md](docs/scala.md#local-gate) for the Scala scripts.

## Development

Use Node.js 24 (see `.nvmrc`). Run all checks before each commit:

```bash
bash scripts/precommit.sh
```

The CI jobs and the precommit script run the same scripts:

| Job | Script | Settings |
| --- | --- | --- |
| `actionlint` | `scripts/check-actionlint.sh [directory]` | |
| `zizmor` | `scripts/check-zizmor.sh [path]...` | `ZIZMOR_MIN_SEVERITY` (default `medium`) |
| `shellcheck` | `scripts/check-shellcheck.sh [directory]` | `SHELLCHECK_SEVERITY` (default `style`) |
| `test` | `scripts/check-test.sh` | |
| `crap` | `scripts/check-crap.sh [directory]` | `CRAP_THRESHOLD` (default `6`), `CRAP_SOURCES` (default `src scripts`) |

`scripts/ensure-tool.sh` supplies the pinned version of actionlint, zizmor, shellcheck, Scala CLI, sbt, crap4s, crap4blood,
cargo-llvm-cov, cargo-crap, ktlint, detekt, Swift, SwiftLint, Lizard, uv and Radon.
If `PATH` has a different version, the script downloads the pinned release into `.tools/` and checks its SHA-256.
Set `TOOLS_DIR` to change the cache directory.
For a different release, set both the version and the archive checksum, for example `SHELLCHECK_VERSION` and `SHELLCHECK_SHA256`.

Reusable workflows and composite actions use `$/path` to call an action of this repository.
`$/` is the repository and the commit of the file that contains it. The path `./` is the checkout of the caller.
actionlint 1.7.12 does not know this syntax. Thus `scripts/check-actionlint.sh` checks the path and gives actionlint the local path.

The CRAP check scores each function with a body. A nested function is a separate unit. Code outside a function is not a unit.
Each `if`, `?:`, loop, `case`, `catch`, `&&`, `||` and `??` adds 1 to the complexity.

The host runs `scripts/protect-main.sh` after the CI workflow is on `main`.
See [docs/protect-main.md](docs/protect-main.md) for the options.

## Documents

- [docs/PRD.md](docs/PRD.md): goal, scope and decisions.
- [docs/typescript.md](docs/typescript.md): inputs of the TypeScript workflow and actions.
- [docs/scala.md](docs/scala.md): inputs of the Scala workflow and actions.
- [docs/rust.md](docs/rust.md): inputs of the Rust workflow and actions.
- [docs/blood.md](docs/blood.md): inputs of the Blood workflow, actions and pin update.
- [docs/kotlin.md](docs/kotlin.md): inputs of the Kotlin workflow and actions.
- [docs/swift.md](docs/swift.md): inputs of the Swift workflow and actions.
- [docs/python.md](docs/python.md): inputs of the Python workflow and actions.
- [docs/dependabot-auto-merge.md](docs/dependabot-auto-merge.md): sample caller, inputs and behaviour of the auto-merge workflow.
- [docs/release.md](docs/release.md): sample caller, inputs and behaviour of the release workflow.
- [docs/stale-work.md](docs/stale-work.md): sample caller, inputs and behaviour of the stale-work check.
- [docs/gate-job.md](docs/gate-job.md): the stable `gate` job in a caller.
- [docs/migration/README.md](docs/migration/README.md): how a caller migrates to `tomiwu/actions@v1`.
- [docs/protect-main.md](docs/protect-main.md): options and behaviour of the branch protection script.
- [docs/overview.md](docs/overview.md): structure and call pattern.
- [GLOSSARY.md](GLOSSARY.md): terms.
- [docs/adr/](docs/adr/): architecture decisions.
