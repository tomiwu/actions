# Dependabot auto-merge

## Sample caller

Add this file to the caller as `.github/workflows/dependabot-auto-merge.yml`:

```yaml
name: Dependabot auto-merge
on:
  pull_request:
permissions: {}
jobs:
  auto-merge:
    uses: tomiwu/actions/.github/workflows/dependabot-auto-merge.yml@v1
    permissions:
      contents: write
      pull-requests: write
    with:
      major-label: "dependencies: major"
      extra-branch-prefixes: deps/pins-
```

Use the trigger `pull_request`. Do not use `pull_request_target`. The workflow does not check out the code of the pull request.

## Before you start

Do these steps in the caller repository:

1. Set a minimum of one required check on the base branch, for example `gate`. Use branch protection or a ruleset.
2. Set the option "Allow auto-merge".
3. Allow the merge method that you use.
4. Make the label for major updates.

If the base branch has no required checks, the job fails and does not merge.

## Inputs

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `major-label` | `dependencies: major` | Label for a major update. |
| `extra-branch-prefixes` | empty | Prefixes of other dependency branches, with a space between each prefix. A prefix is plain text, not a pattern. |
| `merge-method` | `squash` | `squash`, `merge` or `rebase`. |
| `runs-on` | `ubuntu-24.04` | Runner label of the job. |
| `timeout-minutes` | `10` | Time limit of the job. |

## Behaviour

| Pull request | Result |
| --- | --- |
| Patch or minor update from Dependabot | Auto-merge is enabled. GitHub merges when the required checks are green. |
| Major update from Dependabot | The pull request gets the label and does not merge. |
| Dependabot update with an unknown type | No change. |
| Other author with an extra branch prefix in the same repository | Auto-merge is enabled. The workflow does not read the update type. |
| Branch in a fork | No change. |
| All other branches | No change. |

The workflow accepts Dependabot branches that start with `dependabot/`, `dependabot-`, `dependabot_` or an extra prefix.
It checks the update type for all these Dependabot branches. For a group, the highest update type applies.
When there is no change, the job is green and a notice gives the reason.
If a minor update becomes a major update, the workflow disables the auto-merge that it enabled before.

## Limits

- Each person with write access can push a branch with an extra prefix. Use only prefixes that you trust.
- If a workflow opens or updates a pull request with `GITHUB_TOKEN`, a person with write access must
  [approve the workflow runs](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow).
  To start the runs automatically, use a GitHub App token in the workflow that opens the pull request.
- The workflow does not support a merge queue. `GITHUB_TOKEN` cannot add a pull request to the queue.
- The merge uses `GITHUB_TOKEN`. Thus it does not start the `push` workflows on the base branch.
