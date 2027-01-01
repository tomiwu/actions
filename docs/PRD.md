# PRD: tomiwu/actions

## Goal

Keep the GitHub Actions workflows of all projects in one place.
Each project calls the shared workflows with parameters.
A change to a check is made once, in this repository.

## Scope

The repository provides these parts:

1. Reusable CI workflows per language group, with inputs.
2. Composite setup actions per language.
3. One CRAP script per language. Input `crap-threshold`, default 6.
4. A reusable Dependabot auto-merge workflow.
5. A reusable release workflow (`SHA256SUMS` and GitHub Release with generated notes).
6. A parameterized branch protection script.
7. A daily Sandcastle stale-work check.
8. A stable `gate` job pattern for caller repositories.
9. Migration documents for caller repositories.

### Scope per language group

| Group | CI workflow | CRAP tool |
| --- | --- | --- |
| TypeScript | `typescript-ci.yml` | Coverage from the project test runner (LCOV or Istanbul JSON) plus cyclomatic complexity. The tool is named in the TypeScript issue. |
| Scala | `scala-ci.yml` | crap4s (`tomiwu/crap4s`) |
| Rust | `rust-ci.yml` | cargo-llvm-cov plus cargo-crap |
| Blood | `blood-ci.yml` | The crap4blood Action (`tomiwu/crap4blood`), or the crap4blood command-line tool from a pinned commit until the Action exists |
| Kotlin | `kotlin-ci.yml` | JaCoCo coverage plus cyclomatic complexity (detekt or Lizard) |
| Swift | `swift-ci.yml` | Xcode or SwiftPM coverage plus Lizard complexity |
| Python | `python-ci.yml` | coverage.py plus Radon complexity |

Project-specific deployment, signing, hardware tests and release artifacts stay in the caller repository.

## Decisions (veto allowed)

| Id | Decision |
| --- | --- |
| PS1 | Repository name: `tomiwu/actions`. |
| PS2 | Public, MIT licence. |
| GATE | GATE=github: GitHub Actions plus branch protection on `main`. |
| PS5 | Workflows and composite actions in YAML. Shell steps are thin. Logic longer than about 10 lines is TypeScript (Node 24 LTS, vitest). |
| PS6 | Required CI jobs in this repository: `actionlint`, `zizmor`, `shellcheck`, `test` (vitest and self-test workflows that call each reusable workflow on small sample projects under `fixtures/`), `crap` (TypeScript units below 6). |
| D1 | Everything is centralized and parameterized. A caller writes a short `uses: tomiwu/actions/.github/workflows/<lang>-ci.yml@v1` with inputs (`working-directory`, tool versions, `crap-threshold`, extra commands). Composite actions are at `tomiwu/actions/<lang>/setup@v1`. |
| D2 | The CRAP limit is 6 in all stacks, also Scala. Input `crap-threshold`, default 6. A unit fails when its score is 6 or more. See [ADR 0002](adr/0002-crap-threshold-6.md). |
| D3 | Blood uses the crap4blood Action now. The work does not wait for open crap4blood issues. |
| D4 | Versioning: semantic tags `vX.Y.Z` plus the moving major tag `v1`. Callers pin `@v1`. Callers add the Dependabot ecosystem `github-actions`. Third-party actions in this repository are pinned by full SHA and updated by Dependabot. |
| D5 | Each check is one script in this repository. The composite action runs it in Actions. The local gate of a private repository runs the same script at the same tag. |
| D6 | Dependabot auto-merge: patch and minor updates merge on green. A major update gets a label and waits. |
| D7 | Sandcastle stale-work check: a daily scheduled reusable workflow. It finds `Sandcastle` issues or green pull requests with no change for more than 24 hours. It opens one alert issue. It never restarts anything. |
| D8 | Release: a tag push `v*` starts a reusable release workflow. The caller builds the artifacts. The common workflow makes `SHA256SUMS` and a GitHub Release with generated notes. |
| D9 | Branch protection: a parameterized script (repository, required checks), based on the protection script of `tomiwu/crap4blood`. |
| D10 | Each caller has one stable final job `gate` that needs all shared jobs. Branch protection and loops require only `gate`. |
| D11 | Pilot caller: `image-token-saver` (public TypeScript). |
| D12 | Migration waves: 1 pilot; 2 other public TypeScript repositories; 3 public Scala and Rust repositories; 4 public Kotlin and Swift repositories; 5 private repositories with CI (GATE=local, shared scripts); 6 repositories with running loops, between their issues. Forks and inactive repositories are not migrated. |
| D13 | Migration pull requests: if a caller has an active owner bot, a full migration issue is written for the loop of that bot. Else the bot of this project makes the pull request. A migration pull request keeps the current behaviour. A new CRAP gate or a threshold change is a separate pull request. |
| D14 | After the pilot is green, the project-blueprint skill is updated so that new projects call `tomiwu/actions@v1` from the first day. |
| D15 | Loop models: Claude Code is the default. When Claude reaches its limit, the loop uses the Cursor CLI with `claude-opus-5-6-high`, then `gpt-6.3-astra-high`. It goes back to Claude after the reset. Never Composer 2.5. No `-fast` model. No Cursor cloud agents. The reviewer is a different LLM than the author. |

## Test decisions

- Unit tests use vitest. They test the TypeScript logic of the scripts.
- Each reusable workflow has a self-test workflow. The self-test calls the reusable workflow on a small sample project under `fixtures/<lang>/`.
- Each CRAP script has a test with a unit below the limit (passes) and a unit at or above the limit (fails). An empty report fails.
- Each script that runs in Actions also runs in the local gate. A test runs the script directly, outside Actions.
- `actionlint` checks workflow syntax. `zizmor` checks workflow security. `shellcheck` checks shell scripts.
- A deterministic redaction test fails when a sample log contains a fake PAT value.
- Tests do not use the network except to download pinned tools. Tests never use a paid API.
- `scripts/precommit.sh` runs the same checks as CI before each commit.

## Limits (A0.3)

- GATE=github. Branch protection on `main` requires every CI job. Force-push is off.
- A public repository cannot call a reusable workflow from a private repository. This repository is public, so public and private callers can use it.
- A called workflow cannot call a workflow in the same repository with a relative path in all GitHub versions. Self-tests call the local workflow with `./.github/workflows/...`.
- A job from a reusable workflow gets the name `<caller job> / <called job>`. The `gate` job keeps the required check name stable.
- Secrets do not pass to a reusable workflow automatically. A caller passes secrets by name or uses `secrets: inherit`.
- `GITHUB_TOKEN` cannot change files in `.github/workflows/`. A pin-update workflow that changes such files needs a separate token or a pin outside that folder.
- A fine-grained PAT for this repository needs Contents, Issues, Pull requests, Workflows, Administration and Actions, all read and write.
- Cron schedules run in UTC.
- Third-party actions are pinned by full commit SHA.
- The box disk is shared with other loops. Each project uses its own Podman store.
- No personal data in this repository. No names of private repositories.

## Out of scope

- Deployment, signing and hardware tests of caller repositories.
- Forks and inactive repositories.
- The crap4blood Action itself. It stays in `tomiwu/crap4blood`.
