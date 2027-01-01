# Branch protection script

`scripts/protect-main.sh` sets the branch protection of a repository and enables auto-merge.
It needs Git, Node.js 24 and `gh`. Run it from a checkout of `tomiwu/actions`:

```bash
bash scripts/protect-main.sh --repo owner/name --checks gate --dry-run
bash scripts/protect-main.sh --repo owner/name --checks gate
```

The first command prints the JSON of the protection. The second command changes the settings.

## Options

| Option | Default | Meaning |
| --- | --- | --- |
| `--repo owner/name` | The repository of the current git checkout | Repository to protect. |
| `--checks a,b` | `gate` | Required checks, with a comma between the names. |
| `--branch name` | `main` | Branch to protect. |
| `--workflow path` | `.github/workflows/ci.yml` | Workflow on the branch that must contain each given check as a job. An empty value (`--workflow ""`) disables this test. |
| `--keep-existing` | Off | Keeps the required checks that are already set and adds the given checks. |
| `--dry-run` | Off | Prints the JSON and does not call the API. |

The default of `--checks` for `tomiwu/actions` is its five CI jobs, because its CI workflow has no job `gate`.

Without `--repo`, the script uses `gh repo view` in the current checkout. It ignores `GH_REPO`.
A dry run uses the local `origin` URL instead. If the checkout has no `origin`, set `--repo`.
A dry run does not call `gh`, read the existing checks or test the workflow.

## Behaviour

- The given checks are required, and the branch must be up to date before a merge.
- The rules apply to administrators. Force-push and deletion are off. The number of necessary approvals is 0.
- The script replaces the other protection settings of the branch.
  `--keep-existing` keeps the required checks and their GitHub App IDs.
- The script stops before a change if a given check is not a job of the workflow. A check that never reports blocks each merge.
  Use `--workflow ""` for a check from a different source, for example `ci / test` from a reusable workflow.

## Token

`gh` supplies the token. The script removes tokens from the output. The token needs one of these:

- Fine-grained token: the repository permissions `Administration` (read and write) and `Contents` (read).
- Classic token: the scope `repo`.

The user of the token must be an administrator of the repository.
If GitHub returns HTTP 403, the script stops and prints the required permissions and the reply of GitHub.
