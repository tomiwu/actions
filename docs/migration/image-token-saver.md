# Migrate CI to tomiwu/actions@v1

## Goal

Replace the copied CI jobs of this repository with one call to the shared TypeScript workflow of `tomiwu/actions`.
Add one stable job `gate`. Make `gate` the only required check.

Keep the behaviour. The same checks run with the same commands, tool versions and limits. Do not change a threshold.

This repository is the pilot caller. Read these documents first:

- [Migration guide](https://github.com/tomiwu/actions/blob/main/docs/migration/README.md)
- [Gate job](https://github.com/tomiwu/actions/blob/main/docs/gate-job.md)
- [Inputs of the TypeScript workflow](https://github.com/tomiwu/actions/blob/main/docs/typescript.md#reusable-workflow)

## Before you start

- The tag `v1` must exist in `tomiwu/actions`. This command must show it:
  `git ls-remote --tags https://github.com/tomiwu/actions.git v1`.
- If the Actions settings of this repository permit only specified actions, the owner must permit `tomiwu/actions`,
  `actions/checkout` and `actions/setup-node`.
- Compare the section "Current state" with the files on `main`. If a command or a version changed, keep the new value.

## Current state

`.github/workflows/ci.yml` runs for each pull request and for each push to `main`. It has five jobs.
Each job uses `ubuntu-latest`, Node.js `24.22.3` and `npm ci`.

| Job and required check | Command |
| --- | --- |
| `format` | `npm run format` |
| `lint` | `npm run lint` |
| `typecheck` | `npm run typecheck` |
| `test` | `ffmpeg -version`, then `npm run test` |
| `crap` | `npm run crap` |

- The job `test` installs ffmpeg with the local composite action `.github/actions/setup-ffmpeg`.
  The action installs `ffmpeg-static@5.3.0` and adds it to `PATH`.
- The job `crap` runs the local script `scripts/crap.ts`. The script runs the tests with coverage.
  A score of 6 or more fails. The limit is in `scripts/crap-core.ts`.
- The workflow uses no secrets and makes no artifacts.
- `.github/dependabot.yml` does not exist.

## Change

Make these changes in the migration pull request:

1. Add the jobs `ci` and `gate` to `.github/workflows/ci.yml`. Use the YAML of the next section.
2. Keep the five old jobs and `.github/actions/setup-ffmpeg`. The old jobs are required checks until the protection changes.
   Do not add the old jobs to `needs` of `gate`.
3. Add `.github/dependabot.yml`.
4. Do not change `package.json`, `scripts/` or a test.

### Caller workflow

This is the full `.github/workflows/ci.yml` after the cleanup (see the section "Cleanup").
In the migration pull request, the five old jobs are also below `jobs`.

```yaml
name: CI

on:
  push:
    branches: [main]
  pull_request:

permissions:
  contents: read

jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/typescript-ci.yml@v1
    with:
      node-version: "24.22.3"
      runs-on: ubuntu-latest
      extra-setup-command: |
        mkdir -p "$RUNNER_TEMP/ffmpeg"
        npm install --prefix "$RUNNER_TEMP/ffmpeg" ffmpeg-static@5.3.0
        mkdir -p "$RUNNER_TEMP/ffmpeg-bin"
        ln -s "$RUNNER_TEMP/ffmpeg/node_modules/ffmpeg-static/ffmpeg" "$RUNNER_TEMP/ffmpeg-bin/ffmpeg"
        echo "$RUNNER_TEMP/ffmpeg-bin" >> "$GITHUB_PATH"
      format-command: npm run format
      lint-command: npm run lint
      typecheck-command: npm run typecheck
      test-command: |
        ffmpeg -version
        npm run test
      coverage-command: "true"
      crap-command: npm run crap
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

- `extra-setup-command` has the same commands as the local composite action. An input cannot call a local action.
- `ffmpeg -version` is in `test-command`, because the new `PATH` starts in the step after the setup.
- `crap-command` keeps the current CRAP script. The shared script gives a different result for this repository:
  no test loads `scripts/crap.ts`, so the coverage report does not contain it. The current script uses 0% coverage for
  this file and passes. The shared script stops with exit code 2.
- `coverage-command: "true"` does nothing. It is necessary because `npm run crap` makes its own coverage report.
- `crap-threshold: 6` records the limit. The current script does not read it.

### Dependabot

Add `.github/dependabot.yml`:

```yaml
version: 2
updates:
  - package-ecosystem: github-actions
    directory: /
    schedule:
      interval: weekly
```

### Known differences

These differences do not change the result of a check:

- The new check names are `ci / format`, `ci / lint`, `ci / typecheck`, `ci / test` and `ci / crap`.
- The ffmpeg setup runs in all five shared jobs, not only in `test`.
- The shared workflow uses newer versions of `actions/checkout` and `actions/setup-node`. It does not use the npm cache
  and does not keep the Git credentials.
- Each shared job has a time limit of 20 minutes. A full CI run on `main` took less than 2 minutes in November 2026.

## Branch protection

The repository owner does these steps. The loop must not change the branch protection.
This is the sequence of the [gate document](https://github.com/tomiwu/actions/blob/main/docs/gate-job.md#change-the-branch-protection).
`main` is never without a required check.

1. Record the protection. Save the output in a comment on this issue.

   ```bash
   gh api repos/tomiwu/image-token-saver/branches/main/protection \
     --jq '{checks: .required_status_checks.contexts, force_push: .allow_force_pushes.enabled}'
   ```

2. Open the migration pull request. Wait until `gate` and the five old checks are green.
3. Add `gate` to the required checks. Keep the old checks.
4. Merge the migration pull request. Wait until `gate` is green on `main`.
5. Remove the five old names from the required checks. Only `gate` stays.
6. Run the command of step 1 again. `checks` must be `["gate"]` and `force_push` must be `false`.
7. Update the other open pull requests from `main`. Without `gate`, they cannot merge.

Step 3:

```bash
checks=repos/tomiwu/image-token-saver/branches/main/protection/required_status_checks/contexts
gh api --method POST "$checks" -f 'contexts[]=gate'
```

Step 5:

```bash
checks=repos/tomiwu/image-token-saver/branches/main/protection/required_status_checks/contexts
gh api --method DELETE "$checks" -f 'contexts[]=format' -f 'contexts[]=lint' \
  -f 'contexts[]=typecheck' -f 'contexts[]=test' -f 'contexts[]=crap'
```

These commands change only the list of required checks. Force-push stays off.

## Cleanup

The loop makes one pull request for each issue. Thus the owner files a second issue for the cleanup after step 5.
The cleanup pull request does these changes:

1. Remove the jobs `format`, `lint`, `typecheck`, `test` and `crap` from `.github/workflows/ci.yml`.
2. Remove `.github/actions/setup-ffmpeg`.

The implement prompt of the loop tells the agent to keep the old job ids.
Before the cleanup, the owner changes this rule to "keep the job ids `ci` and `gate`", also in the host template of the loop.
Keep `scripts/precommit.sh`. The loop uses it and does not read the names of the GitHub checks.

## Acceptance criteria

Migration pull request:

- [ ] `ci.yml` has the jobs `ci` and `gate` and the five old jobs.
- [ ] `.github/dependabot.yml` has the ecosystem `github-actions`.
- [ ] All old checks also run as `ci / <old name>` with the same commands and the same Node.js version.
- [ ] The jobs `test` and `ci / test` show the same number of tests and the same ffmpeg version.
- [ ] The jobs `crap` and `ci / crap` show the same table. The limit is 6.
- [ ] `gate` is green.
- [ ] `gate` is red on a temporary draft pull request with a test that fails. Close this pull request and delete its branch.
- [ ] `scripts/precommit.sh` passes.

After the merge:

- [ ] `gate` is green on `main`.
- [ ] The branch protection requires only `gate`.
- [ ] Force-push stays off.
- [ ] The cleanup pull request is merged and `gate` is green on `main`.

## Rollback

If only a new release of `tomiwu/actions` has the error, change `@v1` to the last good tag, for example `@v1.0.0`.
Do not roll back the migration.

If the migration pull request is not merged, remove `gate` from the required checks if you added it (step 3). Then close
the pull request.

If the migration pull request is merged:

1. Open one rollback pull request. Revert the cleanup pull request, if it is merged, and the migration pull request.
2. Wait until the five old checks are green on the rollback pull request.
3. Add the old names to the required checks.

   ```bash
   checks=repos/tomiwu/image-token-saver/branches/main/protection/required_status_checks/contexts
   gh api --method POST "$checks" -f 'contexts[]=format' -f 'contexts[]=lint' \
     -f 'contexts[]=typecheck' -f 'contexts[]=test' -f 'contexts[]=crap'
   ```

4. Remove `gate` from the required checks. The rollback pull request has no job `gate`.

   ```bash
   checks=repos/tomiwu/image-token-saver/branches/main/protection/required_status_checks/contexts
   gh api --method DELETE "$checks" -f 'contexts[]=gate'
   ```

5. Merge the rollback pull request. Wait until the five old checks are green on `main`.
6. Run the command of step 1 in "Branch protection". The result must be the same as the record.
7. Update the other open pull requests from `main`.
