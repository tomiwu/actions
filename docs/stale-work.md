# Sandcastle stale-work check

## Sample caller

Add this file to the caller as `.github/workflows/stale-work.yml`:

```yaml
name: Stale work
on:
  schedule:
    - cron: "23 5 * * *"
  workflow_dispatch:
permissions: {}
concurrency:
  group: stale-work
jobs:
  stale-work:
    uses: tomiwu/actions/.github/workflows/sandcastle-stale-work.yml@v1
    permissions:
      issues: write
      pull-requests: read
      checks: read
      contents: read
    with:
      stale-hours: 24
```

The cron time is in UTC. Keep the `concurrency` group: two runs at the same time can open two alert issues.

## Inputs

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `stale-hours` | `24` | An item is stale when it has no change for more than this number of hours. The value must be more than 0. |
| `alert-title` | `Sandcastle stale work` | Title of the alert issue. |
| `label` | `Sandcastle` | Label of the issues to check. |
| `dry-run` | `false` | Find the stale work only. The workflow does not change the alert issue. |
| `runs-on` | `ubuntu-24.04` | Runner label of the job. |
| `timeout-minutes` | `10` | Time limit of the job. |

## Stale work

The time of the last change is the value `updated_at` from GitHub. A comment, a label or a commit changes it.
These items are stale work when they have no change for more than `stale-hours`:

- An open issue with the label.
- An open pull request with green checks, with or without the label. Draft pull requests are included.

Checks are green when there is a minimum of one check run and the conclusion of each check run is `success`, `neutral` or `skipped`.

## Behaviour

| Stale work | Open alert issue | Result |
| --- | --- | --- |
| Yes | No | The workflow opens the alert issue. |
| Yes | Yes | The workflow replaces the text of the alert issue. |
| No | Yes | The workflow closes the alert issue. |
| No | No | No change. |

The alert issue has the title `alert-title` and the author `github-actions[bot]`.
The workflow does not change an issue of a different author, also when the title is the same.
It never restarts, merges, closes or labels other issues or pull requests.

The alert lists the 100 oldest items. Its links go through `redirect.github.com`.
A usual link adds an event to the linked item, and the item can then look new on the next day.

If GitHub gives an error, the job fails and the alert issue does not change.

## Limits

- The workflow reads check runs, for example from GitHub Actions. It does not read commit statuses,
  because these need the additional permission `statuses: read`.
- If you change `alert-title`, close the old alert issue manually.
- GitHub disables the schedule of a public repository after 60 days without activity.
