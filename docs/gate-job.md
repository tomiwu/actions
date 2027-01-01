# Gate job

This document tells you how to add the stable final job `gate` to a caller.
The job `gate` needs all other jobs of the CI workflow. It is the only required check.

## Why

A job of a reusable workflow gets the check name `<caller job> / <called job>`, for example `ci / test`.
The name changes when the caller job or the called job gets a different name.
If `ci / test` is a required check, each such change makes a change of the branch protection necessary.
The name `gate` stays the same. Thus the required checks stay the same also.

## Example

This is a complete caller workflow, `.github/workflows/ci.yml`:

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

- `if: always()` is necessary. Without it, GitHub skips `gate` when `ci` fails. GitHub accepts a skipped job as a green required check.
- `gate` is green only when each needed job has the result `success`. The results `failure`, `cancelled` and `skipped` make it red.
- Do not set `name` on the job `gate`. The name replaces the job id as the check name.
- Do not use `paths` or `branches` filters that skip the workflow for a pull request. Then `gate` does not start, and the pull request cannot merge.

### Jobs that are off

To set a shared job to off, use an input of the shared workflow, for example `run-crap: false`.
GitHub then skips only the called job `ci / crap`. The result of `ci` is `success` when the other called jobs are green, and `gate` is green.

`gate` has no exception for a caller job. If a caller job in `needs` is skipped, `gate` is red.
If a caller job is not always necessary, put the condition on its steps and not on the job. Then the job runs and has the result `success`.

## More caller jobs

Put each job of the caller in `needs`. The other lines of `gate` stay the same:

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/typescript-ci.yml@v1
  package:
    runs-on: ubuntu-24.04
    steps:
      - run: echo "Build the package here"
  gate:
    needs: [ci, package]
    # The other lines are the same as in the example.
```

`gate` does not see a job that is not in `needs`. Such a job can fail and the pull request can merge.
`needs` can contain only jobs of the same workflow file.

## Change the branch protection

Use this sequence when a caller moves from its old checks to `gate`. The branch is never unprotected.

1. Open the migration pull request. Add `ci` and `gate`. Keep each old job that is a required check.
   If you remove an old job now, its required check never reports and the pull request cannot merge.
   If an old job has the id `ci`, use a different id for the new job and put that id in `needs`.
2. Wait until `gate` is green on the pull request.
3. Add `gate` to the required checks. Keep the old checks.
4. Merge the migration pull request. Wait until `gate` is green on `main`.
5. Remove the old check names from the required checks. Only `gate` stays.
6. Remove the old jobs from the workflow in a second pull request.

Between steps 3 and 4, other open pull requests do not have the check `gate` and cannot merge.
After step 4, update their branches from `main`.

These commands do steps 3 and 5 for branch protection. They need `gh` with branch administration access.
Replace `OWNER/REPO`, and replace `lint` and `test` with the old check names:

```bash
checks=repos/OWNER/REPO/branches/main/protection/required_status_checks/contexts
# Step 3: add gate.
gh api --method POST "$checks" -f 'contexts[]=gate'
# Step 5: remove the old checks.
gh api --method DELETE "$checks" -f 'contexts[]=lint' -f 'contexts[]=test'
# Show the required checks.
gh api "$checks"
```

If the caller uses a ruleset, change the required checks in the ruleset in the same sequence.

Do not use `scripts/protect-main.sh` for step 3. It replaces all protection settings, and it stops when `gate` is not yet in the workflow on `main`.

## Sandcastle loop

The Sandcastle loop of a caller requires only `gate`. Do not put the names of other jobs in the loop.
Set the list of required jobs in the loop to `gate` after step 4, when `gate` is on `main`.

## Local gate

A private repository with GATE=local has no required check in GitHub. The loop runs the checks in its container before the merge.

- The local check runs the same scripts as the shared workflow, at the same tag.
  See [typescript.md](typescript.md#local-gate) for the TypeScript CRAP script.
- The local check report on the pull request has one result with the name `gate`.
- `gate` is green only when each script has the exit code 0. A script that did not run makes `gate` red.

The name `gate` in `.sandcastle/checks.json` gives this result. In this example, `scripts/precommit.sh` of the caller runs all scripts and stops at the first error:

```json
{
  "checks": [["gate", "bash scripts/precommit.sh"]]
}
```

Thus the name of the required result is `gate` with GATE=github and with GATE=local.
