# ADR 0003: Phase 2, short caller workflows

Date: 2027-01-02
Status: proposed

## Context

Phase 1 moved the jobs `format`, `lint`, `typecheck`, `test` and `crap` to the shared workflows of `tomiwu/actions`.
The owner asked on 2027-01-02 that each caller only refers to the shared actions, and that all projects have similar CI.

An audit of the 18 callers on 2027-01-02 shows that most callers still have local jobs.
The local jobs are 33 to 198 lines. A typical caller repeats the same patterns:

| Pattern | Local jobs in callers |
| --- | --- |
| `build` with a build command and an artifact upload | miasteczko, gosciniec-uniejow-www, opinie-goscie, kamery-narciarskie, cemetery-run-demo, ai-reception |
| End-to-end tests with Playwright or Chrome for Testing, and a report upload | miasteczko, gosciniec-uniejow-www, opinie-goscie, kamery-narciarskie, cemetery-run-demo |
| A job that downloads the build artifact and runs one command | gosciniec-uniejow-www (`redirects`, `schema`), kamery-narciarskie (`data`) |
| CRAP that reads the coverage of the test job, so the tests run two times | miasteczko |
| A secrets scan with gitleaks and an optional deny-list | automations, dog-house-sensor |
| The `gate` boilerplate, 7 to 10 lines in each caller | all callers |
| A second language in the same repository | ai-reception (Rust jobs) |

These jobs are unique to one caller and stay local:
firmware builds, Windows builds and installers, a macOS build, TestFlight, Lighthouse, a Postgres service job, an arm64 build, and project checks such as `linux-core`, `test-loop` and `action-test`.

The shared workflows also have known gaps: #38 (Blood setup on Windows), #39 (Scala CRAP for an sbt multi-module project), #40 (Swift test job cannot upload result bundles) and #41 (TypeScript CRAP command that needs the coverage folder).

## Decision

1. `typescript-ci.yml` gets an optional job `build`.
   Inputs: `run-build` (default `false`), `build-command` (default `npm run build`), `build-artifact-name`, `build-artifact-path`, `build-artifact-retention-days`, `build-artifact-include-hidden-files`.
   The job uploads the artifact only when `build-artifact-path` is not empty.
2. `typescript-ci.yml` gets an optional job `e2e`.
   Inputs: `run-e2e` (default `false`), `e2e-command`, `e2e-browser` (`none`, `playwright` or `chrome-for-testing`), `playwright-browsers`, `chrome-for-testing-version`, `e2e-download-artifact`, `e2e-download-path`, `e2e-needs-build`, `e2e-report-name`, `e2e-report-path`, `e2e-report-when` (`failure` or `always`), `e2e-retention-days`.
3. Each language CI workflow gets an optional job `checks`. It is a matrix.
   The input `checks` is a JSON list. Each item has `name` and `command`, and optionally `download-artifact`, `download-path`, `needs-build`, `browser` and `extra-setup-command`.
   The default is `[]`, and then the job does not run.
4. Each language CI workflow gets an optional job `secrets`.
   Inputs: `run-secrets` (default `false`), `gitleaks-version`, `gitleaks-sha256`, `secrets-denylist` (default `false`).
   The optional secret `denylist` holds the deny-list. The job never prints a value from the deny-list.
5. The TypeScript test job can upload its coverage report, and the CRAP job can use it.
   Inputs: `coverage-artifact-path` and `crap-reuse-coverage` (default `false`).
   When `crap-reuse-coverage` is `true`, the tests run one time. This extends #41.
6. `kotlin-ci.yml` and `swift-ci.yml` get the build artifact inputs of `rust-ci.yml`: `artifact-name`, `artifact-path` and `artifact-retention-days`.
   `swift-ci.yml` also gets `build-runs-on`, so the build job can use a different runner.
7. A new composite action `tomiwu/actions/gate@v1` holds the gate step.
   The caller job `gate` calls it with `results: ${{ join(needs.*.result, ' ') }}`.
   The action fails unless each result is `success`.
8. The required check name stays `gate`.
   A job of a reusable workflow has the check name `<caller job> / <called job>`. Thus a gate inside the reusable workflow cannot have the name `gate`.
   The gate stays a job in the caller. No caller must change its branch protection in phase 2.
9. A called workflow does not get the `env` values of the caller workflow.
   A command that uses a caller `env` value sets the value in `extra-setup-command`, which runs in each shared job.
10. A caller with a second language adds a second call, for example `uses: tomiwu/actions/.github/workflows/rust-ci.yml@v1`, and adds it to `needs` of `gate` only if the old jobs were in `gate`.

## Compatibility

- `v1.1.0` is a minor release. Each new input is optional, and each new job is off by default.
- A caller of `@v1` that does not change its inputs has the same jobs and the same results after `v1` moves to `v1.1.0`.
- The commands, tool versions and CRAP limits of each caller do not change in phase 2.
- `v1.1.0` does not add a necessary permission or a necessary secret.

## Target caller

A typical TypeScript caller has this shape:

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
      node-version: "26"
      run-build: true
      run-e2e: true
      e2e-browser: playwright
      e2e-command: npm run test:e2e
  gate:
    needs: [ci]
    if: always()
    runs-on: ubuntu-24.04
    steps:
      - uses: tomiwu/actions/gate@v1
        with:
          results: ${{ join(needs.*.result, ' ') }}
```

The goal is 20 to 35 lines for a typical TypeScript caller. A caller with unique jobs is longer.

## Consequences

- A fix to build, end-to-end tests, extra checks, the secrets scan or the gate is made once.
- The caller files become short and similar.
- Unique jobs stay in the caller, with the same commands.
- The release `v1.1.0` must prove compatibility with a run of each current caller shape before `v1` moves.
