# Migration guide

This guide tells you how to move a caller repository to `tomiwu/actions@v1`.

## Rules

- **A migration keeps the behaviour.** The same checks run with the same commands, tool versions and limits.
- A new CRAP gate or a threshold change is a separate pull request. Make it after the migration.
- Deployment, signing, hardware tests and release artifacts that are specific to the project stay in the caller.
- This repository is public. Do not write the name or the data of a private repository here.
  Keep the records of a private caller in that caller.

## Before you start

1. Make sure that the tag `v1` exists.
2. Make sure that `v1` contains the workflow for the language of the caller. If it does not, wait.
3. Examine the [waves](#waves) and find [who makes the pull request](#who-makes-the-pull-request).
4. If the Actions settings of the caller permit only specified actions, permit `tomiwu/actions` and the actions that it uses.

For a caller with GATE=local, read [GATE=local](#gatelocal) also.

## Step 1: Record the current state

Write these items in the migration issue or in the description of the pull request. Do not write secrets.

| Item | Record |
| --- | --- |
| Jobs | Name, command, `working-directory`, runner, tool versions, matrix, services and secrets of each job |
| Triggers | Events, branches and path filters |
| Required checks | Exact names in the branch protection or the ruleset, and in the settings of the loop |
| CRAP limits | Tool, version, limit, source directories and exclusions. Record if a score that is **equal** to the limit fails. |
| Artifacts | Name, files and the jobs or persons that use them |

These commands show the current state. Replace `OWNER/REPO` and `RUN_ID`. Use the last green run on `main`.

```bash
gh api repos/OWNER/REPO/branches/main/protection
gh api repos/OWNER/REPO/rules/branches/main
gh run view RUN_ID --repo OWNER/REPO --json jobs --jq '.jobs[] | [.name, .conclusion] | @tsv'
gh api repos/OWNER/REPO/actions/runs/RUN_ID/artifacts --jq '.artifacts[].name'
```

The first command gives HTTP 404 if `main` has no branch protection.

## Step 2: Write the caller workflow

Add a job that calls the workflow of the language. Put it in the workflow file that contains the old jobs.
The documents for [TypeScript](../typescript.md), [Scala](../scala.md), [Rust](../rust.md), [Blood](../blood.md),
[Kotlin](../kotlin.md), [Swift](../swift.md) and [Python](../python.md) list all inputs.

This caller has its own test command, no format check and no CRAP gate today:

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/typescript-ci.yml@v1
    with:
      node-version: "24"
      test-command: npm run test:unit
      run-format: false
      run-crap: false
```

Compare each default with your record. Set an input for each difference.

| Caller today | Caller workflow |
| --- | --- |
| A different tool version | Set the version input. Do not update the tool in the migration. |
| A different command | Set the command input, for example `lint-command`. |
| No format, lint, typecheck or build check | Set the related input to `false`, for example `run-format: false`. |
| No CRAP gate | Set `run-crap: false`. |
| A CRAP limit that is not 6 | Set `crap-threshold` to the current limit. For example, a Scala caller with the limit 4 keeps 4. |
| A different CRAP tool, or a score equal to the limit passes | Keep the current check with `crap-command`. If the workflow does not have this input, keep the old job and set `run-crap: false`. |
| A matrix | Keep `strategy.matrix` in the job `ci` and give its values to the inputs. |
| More than one project directory or language | Add one caller job for each. |
| A job with secrets, services or project-specific work | Keep this job in the caller. The shared CI workflows do not accept secrets. |

Obey these rules also:

- Keep the old jobs that are required checks until step 5 tells you to remove them.
- Keep the triggers, but remove path filters. If a filter stops the workflow, `gate` does not report.
- While the old and the new job are in one workflow run, give their artifacts different names. Two artifacts with the same name cause a failure.
- Replace a copied workflow for auto-merge, release or stale work only if the behaviour stays the same. Use a separate pull request.

## Step 3: Add the gate job

Copy the job `gate` from [gate-job.md](../gate-job.md#example).
In `needs`, list each shared job and each caller job that must pass before a merge.
Do not add the old jobs that you will remove.

## Step 4: Add Dependabot

Add the ecosystem `github-actions` to `.github/dependabot.yml`. Keep the other entries in the file.

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

The tag `v1` moves to each compatible release without a pull request.
Dependabot opens a pull request for a new major version.

## Step 5: Change the branch protection

Use the commands and the full instructions in [gate-job.md](../gate-job.md#change-the-branch-protection).
The sequence is safe because `main` always has a required check that reports:

1. Open the migration pull request with the old jobs, the new jobs and `gate`.
2. Wait until `gate` is green on the pull request.
3. Add `gate` to the required checks. Keep the old checks.
4. Merge the migration pull request. Wait until `gate` is green on `main`.
5. Remove the old names from the required checks. Set the loop of the caller to require only `gate`.
6. Remove the old jobs in a second pull request, the cleanup pull request.

If `main` had no required checks, do not add protection in the migration. Propose it as a separate change.

## Step 6: Check the result

Before you merge the migration pull request:

1. Compare the new jobs with the record. Each old check must have a new job with the same command and version.
2. Compare the logs. The number of tests and the CRAP limit must be the same.
3. Compare the names and the files of the artifacts. A temporary name is permitted until the cleanup.
4. Make a test that fails on a temporary branch from the migration branch. Open a draft pull request.
   Make sure that `gate` is red. Then close the pull request and delete the branch.

After you merge the cleanup pull request:

1. Make sure that `gate` is green on `main` and is the only required check.
2. Make sure that the artifacts have their initial names.
3. Update the open pull requests from `main`. Make sure that `gate` reports on them.

## Step 7: Roll back if necessary

If only a new release of `tomiwu/actions` has the error, do not roll back the migration.
Open a pull request that changes `@v1` to the last good tag, for example `@v1.0.0`. Go back to `@v1` after the correction.

If the migration pull request is not merged, remove `gate` from the required checks if you added it. Then close the pull request.

If the migration pull request is merged, use this sequence:

1. Open one rollback pull request. Revert the cleanup pull request, if it is merged, and the migration pull request.
2. Wait until the old checks are green on the rollback pull request.
3. Add the old names to the required checks, if you removed them. Keep `gate`.
4. Remove `gate` from the required checks. Set the loop to require the old names.
5. Merge the rollback pull request. Wait until the old checks are green on `main`.
6. Update the other open pull requests from `main`.

Do step 3 before step 4. Then `main` is never without protection.
Do step 4 before step 5. The rollback pull request has no job `gate` and cannot merge while `gate` is required.

## Waves

Migrate the repositories in this sequence:

| Wave | Repositories |
| --- | --- |
| 1 | Pilot: one public TypeScript repository. See the [migration issue text](image-token-saver.md). |
| 2 | The other public TypeScript repositories |
| 3 | Public Scala and Rust repositories |
| 4 | Public Kotlin and Swift repositories |
| 5 | Private repositories with CI. They use GATE=local and the shared scripts at the same tag. |
| 6 | Repositories with running loops, between their issues |

Forks and inactive repositories are not migrated.

For wave 6, wait until the loop has no issue in work and no open pull request.
Do not let the loop start the next issue until `gate` is its only required check.
Other open pull requests do not have `gate` and cannot merge during step 5.

## Who makes the pull request

| Caller | Procedure |
| --- | --- |
| Has an active owner bot | Write a full migration issue in the caller. The loop of the owner bot makes the pull request. |
| Has no active owner bot | The bot of this project makes the pull request. |

A full migration issue contains:

- The record from step 1.
- The caller workflow with all inputs, the job `gate` and the Dependabot entry.
- The sequence from step 5 and the name of the role that changes the branch protection.
- The checks from step 6 as acceptance criteria.
- The rollback from step 7.
- The rule that the migration keeps the behaviour.

The bot needs write access to Contents, Pull requests and Workflows. A change of the branch protection also needs Administration.

## GATE=local

With GATE=local, the local gate decides if a pull request can merge. GitHub has no required check.
The local gate runs the shared scripts from `tomiwu/actions` at the **same tag** as the caller workflow.

Use the steps of this guide with these differences:

- Steps 2 and 3: If the caller also has a workflow in GitHub Actions, migrate it. Its result does not decide the merge.
- Step 5: There is no branch protection to change. Change the local gate in the migration pull request.
  A cleanup pull request is not necessary.
  Set the loop to require only the local result `gate`. See [gate-job.md](../gate-job.md#local-gate).
- Step 6: Make sure that the local gate is red when a test fails.
- Step 7: Revert the migration pull request and set the loop to its old checks.

This example is a part of `scripts/precommit.sh` in a TypeScript caller that has a CRAP gate with the limit 6 today:

```bash
set -euo pipefail
tag=v1
actions="$(mktemp -d)"
trap 'rm -rf "$actions"' EXIT
git clone --quiet --depth 1 --branch "$tag" https://github.com/tomiwu/actions.git "$actions"
git -C "$actions" rev-parse HEAD
npm ci --prefix "$actions" --omit=dev --ignore-scripts
npm run test -- --coverage
node "$actions/scripts/crap-typescript.mts" --threshold 6
```

- Each run makes a new clone, because the tag `v1` moves. An old clone does not get the newest release.
- The commit in the output shows which release the gate used. Put it in the check report.
- If you change the tag in the caller workflow, change `tag` also.
- Keep the local commands for the checks that have no shared script.

For the other scripts, see the section "Local gate" for [TypeScript](../typescript.md#local-gate),
[Scala](../scala.md#local-gate), [Rust](../rust.md#local-gate), [Blood](../blood.md#local-gate),
[Kotlin](../kotlin.md#local-gate), [Swift](../swift.md#local-gate) and [Python](../python.md#local-gate).
