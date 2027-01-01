#!/usr/bin/env bash
# Set branch protection after the CI workflow is on the branch. It needs node and gh (with administration access).
# A caller can set these variables:
#   PROTECT_REPO      repository                       (default tomiwu/actions)
#   PROTECT_BRANCH    protected branch                 (default main)
#   PROTECT_CHECKS    required checks, space-separated (default: the five CI jobs of this repository)
#   PROTECT_WORKFLOW  workflow file with these jobs    (default .github/workflows/ci.yml)
set -euo pipefail
REPO="${PROTECT_REPO:-tomiwu/actions}"
BRANCH="${PROTECT_BRANCH:-main}"
CHECKS="${PROTECT_CHECKS:-actionlint zizmor shellcheck test crap}"
WORKFLOW="${PROTECT_WORKFLOW:-.github/workflows/ci.yml}"

# A required check without a job blocks each pull request. Thus make sure that each job exists.
workflow="$(gh api "repos/$REPO/contents/$WORKFLOW?ref=$BRANCH" -H 'Accept: application/vnd.github.raw')" || {
  echo "$WORKFLOW is not on $BRANCH. Branch protection is not changed." >&2
  exit 1
}
read -r -a jobs <<<"$CHECKS"
for job in "${jobs[@]}"; do
  grep -qE "^  $job:[[:space:]]*$" <<<"$workflow" || {
    echo "CI job $job is missing on $BRANCH. Branch protection is not changed." >&2
    exit 1
  }
done

# strict: the branch must be up to date before the merge.
body="$(node -e 'console.log(JSON.stringify({
  required_status_checks: { strict: true, contexts: process.argv.slice(1) },
  enforce_admins: true,
  required_pull_request_reviews: { required_approving_review_count: 0 },
  restrictions: null,
  allow_force_pushes: false,
  allow_deletions: false,
}))' -- "${jobs[@]}")"
gh api --method PUT "repos/$REPO/branches/$BRANCH/protection" --input - >/dev/null <<<"$body"
echo "Branch protection is set on $BRANCH of $REPO. Required checks: ${jobs[*]}"
