# TypeScript

This document tells you how to use the TypeScript CI workflow, the setup action and the CRAP action.

## Reusable workflow

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/typescript-ci.yml@v1
    with:
      working-directory: .
      crap-threshold: 6
```

The jobs are `format`, `lint`, `typecheck`, `test` and `crap`.
Each job installs the project, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `node-version` | `"24"` | Node.js version. |
| `package-manager` | `npm` | `npm`, `pnpm` or `yarn`. |
| `install-command` | empty | Install command. Empty: clean install with the package manager. |
| `format-command` | `npm run format` | Command of the job `format`. |
| `lint-command` | `npm run lint` | Command of the job `lint`. |
| `typecheck-command` | `npm run typecheck` | Command of the job `typecheck`. |
| `test-command` | `npm run test` | Command of the job `test`. |
| `coverage-command` | empty | Command that makes the coverage report in the job `crap`. Empty: `test-command` with `--coverage`. |
| `extra-setup-command` | empty | Command that runs after the install in each job, for example to install a media tool. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `crap-threshold` | `6` | CRAP limit. A unit fails when its score is equal to or more than the limit. |
| `crap-command` | empty | Command that replaces the shared CRAP script. It gets the limit in the variable `CRAP_THRESHOLD`. |
| `crap-sources` | `src scripts` | Source directories for the shared CRAP script, with a space between each directory. |
| `coverage-file` | empty | Coverage report. Empty: `coverage/coverage-final.json`, then `coverage/lcov.info`. |
| `run-format` | `true` | Run the job `format`. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-typecheck` | `true` | Run the job `typecheck`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label of each job. |
| `timeout-minutes` | `20` | Time limit of each job. |

A command can have more than one line. It runs in `bash` and stops at the first error.

## Setup action

```yaml
- uses: tomiwu/actions/typescript/setup@v1
  with:
    package-manager: pnpm
```

The inputs are `node-version`, `package-manager`, `working-directory` and `install-command`.
They have the same defaults as in the workflow.

| Package manager | Clean install |
| --- | --- |
| `npm` | `npm ci` |
| `pnpm` | `pnpm install --frozen-lockfile` |
| `yarn` 1 | `yarn install --frozen-lockfile` |
| `yarn` 2 or later | `yarn install --immutable` |

For pnpm and yarn, the action enables Corepack.
Set the field `packageManager` in `package.json` to pin the version.
Node.js 25 and later do not contain Corepack. For these versions, install the package manager in `install-command`.

## CRAP action

```yaml
- uses: tomiwu/actions/typescript/crap@v1
  with:
    coverage-command: npm run coverage
    crap-threshold: 6
```

The inputs `working-directory`, `test-command`, `coverage-command`, `coverage-file`, `crap-threshold`, `crap-command`
and `crap-sources` have the same meaning as in the workflow. There are two differences:

- `test-command` is empty by default. If `coverage-command` is empty also, the action uses the existing report.
- `node-version` (default `"24"`) selects the Node.js version for the CRAP script only. It must be 24 or later.
  The steps after this action use this version also.

### Coverage report

The script reads an Istanbul JSON report or an LCOV report. It finds the format from the contents.
Use the JSON report if you can. LCOV has no columns, so the score of a unit that shares a line with a different unit is less accurate.

The report must contain each source file that has a function. If a file is missing, the check fails.
For vitest, set `coverage.include`, for example to `["src/**/*.ts"]`. Then the report contains the files without a test also.

The default coverage command adds `--coverage` to `test-command`. vitest and Jest accept this option.
For a different test runner, set `coverage-command`.
If `crap-command` makes its own report, set `coverage-command: "true"`.

### Result

| Exit code | Meaning |
| --- | --- |
| 0 | All scores are below the limit. |
| 1 | A score is equal to or more than the limit, there are no TypeScript files, or there are no units. |
| 2 | The check cannot run, for example because the coverage report is missing or empty. |

## Local gate

The same script runs outside GitHub Actions. Get this repository at the same tag and install its packages:

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
npm ci --prefix ../actions --omit=dev --ignore-scripts
```

Then make the coverage report and run the script in the project directory:

```bash
npm run test -- --coverage
node ../actions/scripts/crap-typescript.mts --threshold 6
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--threshold` | `6` | CRAP limit. |
| `--root` | `.` | Project directory. |
| `--source` | `src scripts` | Source directories. You can use this option more than one time. |
| `--coverage` | `coverage/coverage-final.json`, then `coverage/lcov.info` | Coverage report. |
| `--allow-no-files` | off | Pass when there are no TypeScript files. |
| `--list-files` | off | Show the source files and stop. |
