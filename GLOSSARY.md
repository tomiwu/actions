# Glossary

| Term | Meaning |
| --- | --- |
| Caller | A repository that calls a reusable workflow or a composite action from `tomiwu/actions`. |
| Reusable workflow | A workflow with the trigger `workflow_call`. A caller job uses it with `uses:`. |
| Composite action | An action with `runs.using: composite`. A caller step uses it with `uses:`. |
| Input | A parameter of a reusable workflow or composite action. |
| Gate job | The stable final job `gate` in a caller. It needs all shared jobs. It is the only required check. |
| CRAP | Change Risk Anti-Patterns score: `complexity^2 * (1 - coverage)^3 + complexity`. |
| crap-threshold | Input that sets the CRAP limit. Default 6. A unit fails when its score is equal to or more than the limit. |
| Moving major tag | The tag `v1` that moves to the newest compatible release. |
| GATE=github | Merge gate with GitHub Actions and branch protection on `main`. |
| GATE=local | Merge gate with local checks in the Sandcastle container and a check report on the pull request. |
| Sandcastle loop | The local agent loop that takes issues with the label `Sandcastle` and opens pull requests. |
| Stale work | A `Sandcastle` issue or a green pull request with no change for more than 24 hours. |
| Self-test workflow | A workflow in this repository that calls a reusable workflow on a sample project under `fixtures/`. |
| Migration pull request | A pull request in a caller that replaces copied workflows with calls to `tomiwu/actions@v1`. |
