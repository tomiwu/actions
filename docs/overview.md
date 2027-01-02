# Overview

## Structure

```
.github/workflows/      reusable workflows (<lang>-ci.yml, auto-merge, release, stale-work)
<lang>/setup/action.yml composite setup action per language
<lang>/crap/action.yml  composite CRAP action per language
blood/update/           composite action of the Blood pin update
dependabot/auto-merge/  composite action of the auto-merge workflow
release/                composite action of the release workflow
stale-work/             composite action of the stale-work check
scripts/                one script per check, used by Actions and by the local gate
src/                    TypeScript logic of the scripts
fixtures/<lang>/        small sample projects for the self-test workflows
docs/                   PRD, overview, ADRs, migration documents
.sandcastle/            Sandcastle loop of this repository
```

The folders are made by the issues. At setup time only the documents and the loop files exist.

## Call pattern

1. The caller has one workflow file for CI. Its job `ci` calls the language workflow at `@v1`.
2. The caller sets inputs only where it differs from the defaults.
3. The caller adds the job `gate`. The job `gate` needs `ci` and fails unless the result is `success`.
4. Branch protection and the loop require only `gate`.

See [gate-job.md](gate-job.md) for the complete example.

## Inputs (common to all language workflows)

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. |
| `crap-threshold` | `6` | CRAP limit. |
| tool version inputs | newest stable at release | For example `node-version`, `scala-version`, `rust-toolchain`. |
| command inputs | language default | For example `format-command`, `lint-command`, `test-command`, `extra-command`. |

Each language issue defines the exact input list.

## Versions

Callers pin `@v1`. See [release.md](release.md#release-tomiwuactions) for the release process.
