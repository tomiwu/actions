# Blood

This document tells you how to use the Blood CI workflow, the setup action, the CRAP action and the pin update.
[Blood](https://blood-lang.org) has the commands `check`, `lint`, `test` and `build`. The CRAP tool is [crap4blood](https://github.com/tomiwu/crap4blood).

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
Each job installs Blood, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `blood-version` | empty | Blood version, for example `0.0.30`. Empty: the field `toolchain` of the project manifest. See [Blood version](#blood-version). |
| `check-command` | `blood check` | Command of the job `check`. |
| `lint-command` | `blood lint` | Command of the job `lint`. |
| `test-command` | `blood test` | Command of the job `test`. |
| `build-command` | `blood build --release` | Command of the job `build`. |
| `extra-setup-command` | empty | Command that runs after the setup in each job. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `crap-threshold` | `6` | CRAP limit. A function fails when its score is equal to or more than the limit. |
| `crap-coverage-file` | empty | LCOV report, relative to the **root of the repository**. Empty: bloodwork runs the tests and measures the coverage. |
| `crap4blood-version` | empty | crap4blood release, for example `0.1.0` or `latest`. Empty: the version of the pinned crap4blood Action. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-build` | `true` | Run the job `build`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label. Blood setup supports Linux x86-64 and macOS arm64. |
| `timeout-minutes` | `20` | Time limit of each job. |

### Blood version

Write the version in the manifest of the project, `package.blood` or `workspace.blood`:

```
toolchain: "0.0.30"
```

The workflow reads the manifest in `working-directory`. It does not read a manifest in a parent directory.
If there is no field `toolchain` in this manifest, set `blood-version`.
If you set `blood-version`, it has priority over the manifest.

## Setup action

```yaml
- uses: tomiwu/actions/blood/setup@v1
```

The inputs are `blood-version` and `working-directory`. They have the same meaning as in the workflow.
The action calls the action `setup-blood` of the Blood repository, pinned by commit SHA.
On Linux, it also installs Clang and lld if they are not on `PATH`.

## CRAP action

Use this action after the setup action.

```yaml
- uses: tomiwu/actions/blood/crap@v1
  with:
    crap-threshold: 6
```

The inputs are `working-directory`, `crap-threshold`, `crap-coverage-file` and `crap4blood-version`.
The output `failures` is the number of functions that fail. It is empty when the check cannot run.

### Method

The action calls the **crap4blood Action** `tomiwu/crap4blood`, release v0.1.0, pinned by commit SHA.
It does not build the command-line tool from source, because crap4blood has a root `action.yml` and a release.

The crap4blood Action reads the Blood version only from a manifest in the root of the repository.
It stops when the project is in a subdirectory or when the manifest has no field `toolchain`.
Thus our action sets the installed version in the manifest in the root before the check and restores the original file after it.
Then crap4blood uses the same Blood version as the other jobs, also when you set `blood-version`.
If the field `toolchain` in the root has the installed version, the action does not change the file.

The pinned crap4blood Action also selects the bloodwork commit.

### Result

crap4blood writes one annotation for each function that fails.
The step fails when a score is equal to or more than `crap-threshold`, or when the check cannot run.
crap4blood reads the file `crap4blood.json` of the project. `crap-threshold` has priority over the threshold in this file.

## Pin update

The reusable workflow `update-blood.yml` looks for a new Blood release and a new bloodwork commit.
It changes the pins on a new branch, opens a pull request and starts CI on the branch.
Add this file to the caller as `.github/workflows/update-blood.yml`:

```yaml
name: Update Blood
on:
  schedule:
    - cron: "17 5 * * 1"
  workflow_dispatch:
permissions: {}
jobs:
  update:
    uses: tomiwu/actions/.github/workflows/update-blood.yml@v1
    permissions:
      actions: write
      contents: write
      pull-requests: write
    with:
      update-files: package.blood
      ci-workflows: ci.yml
```

The cron time is in UTC. The schedule is in the caller because a reusable workflow cannot start itself.

Do these steps in the caller repository:

1. Set the option "Allow GitHub Actions to create and approve pull requests".
2. Add the trigger `workflow_dispatch` to each workflow in `ci-workflows`. A pull request from `GITHUB_TOKEN` does not start CI.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `update-files` | `package.blood` | Files with pins, with a space between each file. The paths are relative to the root of the repository. |
| `ci-workflows` | `ci.yml` | Workflow files to start on the new branch, with a space between each file. Empty: start no workflow. |
| `branch-prefix` | `deps/blood-` | Prefix of the name of the new branch. |
| `blood-repository` | `anomalyco/blood` | Repository with the Blood releases. |
| `bloodwork-repository` | `gothammm/bloodwork` | Repository of bloodwork. |
| `dry-run` | `false` | Find the new pins only. The workflow does not make a branch or a pull request. |
| `runs-on` | `ubuntu-24.04` | Runner label of the job. |
| `timeout-minutes` | `10` | Time limit of the job. |

### Pins

| Pin in a file | Change |
| --- | --- |
| `toolchain: "X.Y.Z"`, `setup-blood@vX.Y.Z`, `blood-version: X.Y.Z`, `BLOOD_VERSION=X.Y.Z` | The new Blood version. All these pins must have the same version. |
| `Blood X.Y.Z` in a text | The new Blood version, if the text has the current version. |
| SHA-256 of a Blood release file, for example in `BLOOD_SHA256_X86_64=` | The checksum of the same file in the new release. |
| `COMMIT=` or `BLOODWORK_COMMIT=` with a full commit SHA | The newest commit of bloodwork. |

- One of the files must have a Blood pin. A bloodwork pin is optional. With `blood-ci.yml`, it is not necessary.
- The workflow never selects an older Blood version.
- If a pull request for the same pins is open, the workflow changes nothing.
- `GITHUB_TOKEN` cannot change files in `.github/workflows/`. Keep the pins in other files.
- The workflow does not merge the pull request.

## Local gate

The same CRAP tool runs outside GitHub Actions. It needs Blood, Clang, lld, `bloodwork` and Node.js 24 or later.
The crap4blood documents tell you [how to install bloodwork](https://github.com/tomiwu/crap4blood#build).

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
blood check
blood lint
blood test
blood build --release
"$(bash ../actions/scripts/ensure-tool.sh crap4blood)" . --threshold 6
```

`ensure-tool.sh` downloads the release of crap4blood and checks its SHA-256. It supports Linux x86-64 and macOS arm64.
For a different release, set `CRAP4BLOOD_VERSION` and `CRAP4BLOOD_SHA256`.
