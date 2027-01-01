# ADR 0001: Centralized, parameterized workflows

Date: 2027-01-01
Status: accepted

## Context

Many repositories have their own copies of the same CI jobs: `format`, `lint`, `typecheck`, `test`, `build` and `crap`.
The copies differ in tool versions, commands and CRAP limits.
A fix must be repeated in each repository.

## Decision

- One public repository, `tomiwu/actions`, holds the workflows and composite actions.
- Each reusable workflow and composite action has inputs for all values that differ between callers.
- A caller writes a short `uses: tomiwu/actions/.github/workflows/<lang>-ci.yml@v1` block with inputs.
- Each check is one script. Actions and the local gate run the same script.
- Callers pin the moving major tag `@v1`.

## Consequences

- A fix is made once and reaches all callers on `@v1`.
- A breaking change needs `v2`.
- A caller with a special need uses an input or an extra command, not a copy.
- The required check names change in callers. The stable `gate` job solves this.
