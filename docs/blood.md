# Blood

This document tells you how to use the Blood CI workflow, its actions and the pin-update workflow.
The CRAP tool is [crap4blood](https://github.com/tomiwu/crap4blood). The coverage tool is [bloodwork](https://github.com/gothammm/bloodwork).

## Reusable workflow

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/blood-ci.yml@v1
    with:
      working-directory: .
      crap-threshold: 6
```

The jobs are `check`, `lint`, `test`, `build` and `crap`.
Each job installs the Blood toolchain, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `blood-version` | empty | Blood version, for example `"0.0.30"`. Empty: toolchain pin of the project. See [Setup action](#setup-action). |
| `check-command` | `blood check` | Command of the job `check`. |
| `lint-command` | `blood lint` | Command of the job `lint`. |
| `test-command` | `blood test` | Command of the job `test`. |
| `build-command` | `blood build --release` | Command of the job `build`. It builds the `entry` of the package. |
| `extra-setup-command` | empty | Command that runs after the setup in each job. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `artifact-name` | `blood-build` | Name of the workflow artifact with the build output. |
| `artifact-path` | empty | Files that the job `build` uploads, relative to the **root of the repository**. Empty: no upload. |
| `crap-threshold` | `6` | CRAP limit. A unit fails when its score is equal to or more than the limit. |
| `crap-command` | empty | Command that replaces the shared CRAP script. It gets the limit in the variable `CRAP_THRESHOLD`. |
| `crap-coverage-file` | empty | LCOV report, relative to the project directory. Empty: bloodwork measures the coverage. |
| `crap4blood-version` | pinned commit | Full commit SHA of `tomiwu/crap4blood`. |
| `bloodwork-version` | pinned commit | Full commit SHA of `gothammm/bloodwork`. |
| `run-check` | `true` | Run the job `check`. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-build` | `true` | Run the job `build`. Set it to `false` for a package without an `entry`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label of each job. The runner must be Linux x86-64 or macOS arm64. |
| `timeout-minutes` | `20` | Time limit of each job. |

A command can have more than one line. It runs in `bash` and stops at the first error.

## Setup action

```yaml
- uses: tomiwu/actions/blood/setup@v1
  with:
    blood-version: "0.0.30"
```

The inputs are `blood-version` and `working-directory`. They have the same meaning as in the workflow.

- If `blood-version` is empty, the action installs the `toolchain:` pin of `workspace.blood` or `package.blood`.
  Thus CI on a pin-update pull request uses the new version. Without this pin, set `blood-version`.
- If `blood-version` is not empty, it has priority over the pin of the project.
- The action installs Clang and lld with `apt-get` when the runner does not have them.

The action calls `setup-blood` of `anomalyco/blood` at a pinned commit. Dependabot updates this commit.

## CRAP action

Use this action after the setup action.

```yaml
- uses: tomiwu/actions/blood/crap@v1
  with:
    crap-threshold: 6
```

The inputs have the same names, defaults and meanings as in the workflow.
`node-version` (default `"24"`) selects the Node.js version for the shared CRAP script. It must be 24 or later.

### Method

`tomiwu/crap4blood` had no root `action.yml` and no release when this workflow was made.
Thus the script builds the crap4blood command-line tool from a pinned commit and runs it with `--threshold`.
It builds bloodwork from a pinned commit in the same way. It does not build bloodwork when `crap-coverage-file` is set.
The installed Blood toolchain builds both tools. A new Blood version can need a newer `crap4blood-version` or `bloodwork-version`.

### Result

| Exit code | Meaning |
| --- | --- |
| 0 | All scores are below the limit. |
| 1 | A score is equal to or more than the limit. |
| 2 | The check cannot run, for example because a test failed or there are no units. |

crap4blood reads the file `crap4blood.json` of the project. `crap-threshold` has priority over its `threshold`.
Its other settings have an effect. For example, `exclude` removes units, and with `baseline` only a regression fails.

## Local gate

The same script runs outside GitHub Actions. It needs `blood`, Clang, lld, Git and Node.js 24 or later. It needs no npm packages.

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
blood check
blood lint
blood test
blood build --release
bash ../actions/scripts/crap-blood.sh --threshold 6
```

| Option of `crap-blood.sh` | Default | Meaning |
| --- | --- | --- |
| `--threshold` | `6` | CRAP limit. |
| `--root` | `.` | Project directory. |
| `--lcov` | empty | LCOV report, relative to the project directory. |

The variables `CRAP4BLOOD_VERSION` and `BLOODWORK_VERSION` select different commits.
The script keeps the two programs in `.tools/` of the `actions` clone. Set `TOOLS_DIR` to change this directory.

## Pin update

The workflow `update-blood.yml` compares the pins with the newest Blood release and the newest bloodwork commit.
When a pin is old, it opens one pull request. Add this file to the caller as `.github/workflows/update-blood.yml`:

```yaml
name: Update Blood
on:
  schedule:
    - cron: "17 5 * * 1"
  workflow_dispatch:
permissions: {}
concurrency:
  group: update-blood
jobs:
  update:
    uses: tomiwu/actions/.github/workflows/update-blood.yml@v1
    permissions:
      actions: write
      contents: write
      pull-requests: write
    with:
      pin-files: Containerfile README.md
      bloodwork-file: scripts/install-bloodwork.sh
```

The cron time is in UTC. All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Directory of the files with the pins. |
| `manifest-files` | `package.blood` | Manifests with a `toolchain:` pin. The first manifest has the current version. |
| `pin-files` | empty | Other files with the Blood version or the SHA-256 of a Blood release file. |
| `bloodwork-file` | empty | File with the full bloodwork commit SHA. It must not have a different commit SHA. Empty: no bloodwork update. |
| `extra-command` | empty | Command that runs after the pin change and before the commit. It does not get the token. |
| `branch-prefix` | `deps/blood-` | Start of the branch name. The new versions follow it. |
| `ci-workflow` | `ci.yml` | Workflow file to start on the new branch. Empty: none. |
| `dry-run` | `false` | Find the update only. |
| `runs-on` | `ubuntu-24.04` | Runner label of the job. |
| `timeout-minutes` | `10` | Time limit of the job. |

Put a space or a line break between the files of a list.

- In `pin-files`, the workflow replaces **each** occurrence of the current Blood version and of the release checksums. A file without a pin is an error.
- A pull request from `GITHUB_TOKEN` starts no workflow. Thus the workflow starts `ci-workflow` on the branch.
  The CI workflow of the caller must have the trigger `workflow_dispatch`.
- The repository setting "Allow GitHub Actions to create and approve pull requests" must be on.
- The workflow does nothing when a pull request for the same versions exists, also when it is closed.
  Close the pull request to refuse an update.
- `GITHUB_TOKEN` cannot change a file in `.github/workflows/`. Keep the pins in other files, or give a different token in the secret `token`.
  The token needs Contents, Pull requests, Workflows and Actions, all read and write.
  A pull request from this token starts CI. Set `ci-workflow: ""` to prevent a second run.

The action `tomiwu/actions/blood/update-pins@v1` has the same inputs, without `runs-on` and `timeout-minutes`.
