# Gate job

Make `gate` the final job in the caller's CI workflow. It is the only required check.

## Why

A job of a reusable workflow gets the check name `<caller job> / <called job>`, for example `ci / test`.
If you rename either job, the check name changes.
If you require only `gate`, you can rename those jobs without a change to branch protection.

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

- Keep `if: always()`. Without it, GitHub skips `gate` when `ci` fails. GitHub accepts a skipped job as a successful required check.
- Each job in `needs` must have the result `success`. The results `failure`, `cancelled` and `skipped` fail this check.
- Do not set `name` on `gate`. GitHub uses that name instead of the job ID.
- Do not use filters that skip the workflow for a pull request. If `gate` does not start, the pull request cannot merge.

To disable a job inside the shared workflow, use its input. For example, set `run-crap: false` under `ci.with`.
GitHub skips `ci / crap`. The result of `ci` is still `success` if the other jobs pass.

## More caller jobs

List each caller job in `needs`. For example, to require both `ci` and `web`, change only `needs` to `needs: [ci, web]`.
`gate` cannot check a job in a different workflow or a job that is not in `needs`.

If an input can disable a caller job, check that job separately.
In this example, only a manual run with `skip-web` set to `true` can skip `web`.
Pull requests and pushes to `main` require both jobs.

```yaml
name: CI
on:
  pull_request:
  push:
    branches: [main]
  workflow_dispatch:
    inputs:
      skip-web:
        type: boolean
        default: false
permissions:
  contents: read
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/typescript-ci.yml@v1
  web:
    if: ${{ !inputs.skip-web }}
    uses: tomiwu/actions/.github/workflows/typescript-ci.yml@v1
    with:
      working-directory: web
  gate:
    needs: [ci, web]
    if: always()
    runs-on: ubuntu-24.04
    timeout-minutes: 5
    steps:
      - name: Check both results
        env:
          CI_RESULT: ${{ needs.ci.result }}
          WEB_RESULT: ${{ needs.web.result }}
          SKIP_WEB: ${{ inputs.skip-web }}
        run: |
          test "$CI_RESULT" = success
          [[ "$WEB_RESULT" == success || ( "$WEB_RESULT" == skipped && "$SKIP_WEB" == true ) ]]
```

If you add another job to this version, add it to `needs` and check its result in the step.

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

For branch protection, use `gh` with branch administration access. Replace `OWNER/REPO` in each command block.
For a ruleset, change the required checks in the ruleset in the same sequence.

Step 3: Add `gate`. Check that the list still contains the old names.

```bash
checks=repos/OWNER/REPO/branches/main/protection/required_status_checks/contexts
gh api --method POST "$checks" -f 'contexts[]=gate'
gh api "$checks"
```

Do not use `scripts/protect-main.sh` for step 3. It replaces the protection settings and requires `gate` on `main`.

Step 5: Wait until the migration pull request has merged and `gate` is green on `main`.
Then remove the old checks. Replace `lint` and `test` with the old check names.

```bash
checks=repos/OWNER/REPO/branches/main/protection/required_status_checks/contexts
gh api --method DELETE "$checks" -f 'contexts[]=lint' -f 'contexts[]=test'
gh api "$checks"
```

## Sandcastle loop

After step 4, set the Sandcastle loop of the caller to require only `gate`.

## Local gate

A private repository with GATE=local has no required check in GitHub. The loop runs the checks in its container before the merge.

- The local check runs the same scripts as the shared workflow, at the same tag.
  See [typescript.md](typescript.md#local-gate) for the TypeScript CRAP script.
- The local check report on the pull request has one result with the name `gate`.
- `gate` is green only when each script has the exit code 0. A script that did not run makes `gate` red.

In `.sandcastle/checks.json`, keep the caller's `setup` command. Use `"true"` if no setup is necessary.
In this example, `scripts/precommit.sh` runs all scripts and stops at the first error:

```json
{
  "setup": "true",
  "checks": [["gate", "bash scripts/precommit.sh"]]
}
```
