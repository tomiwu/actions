# Release

The first part tells a caller how to use the shared release workflow.
The last part, [Release tomiwu/actions](#release-tomiwuactions), is for the maintainers of this repository.

## Sample caller

Add this file to the caller as `.github/workflows/release.yml`. Replace the build command:

```yaml
name: Release
on:
  push:
    tags: ["v*"]
permissions:
  contents: read
jobs:
  build:
    runs-on: ubuntu-24.04
    timeout-minutes: 20
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
        with:
          persist-credentials: false
      - name: Build the files of the release in dist
        run: bash scripts/build.sh
      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: release-artifacts
          path: dist
          if-no-files-found: error
  release:
    needs: build
    uses: tomiwu/actions/.github/workflows/release.yml@v1
    permissions:
      contents: write
    with:
      prerelease: ${{ contains(github.ref_name, '-') }}
```

The workflow does not read the prerelease state from the tag. The expression in the sample sets it for tags such as `v1.2.3-rc.1`.

## Inputs

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `artifact-name` | `release-artifacts` | Name of the workflow artifact. To use more than one artifact, set a glob pattern, for example `release-*`. |
| `checksum-file` | `SHA256SUMS` | Name of the checksum file. |
| `draft` | `false` | Make a draft release. |
| `prerelease` | `false` | Mark the release as a prerelease. |
| `dry-run` | `false` | Make the checksum file only. The workflow does not check the tag and does not make a release. |
| `runs-on` | `ubuntu-24.04` | Runner label of the job. |
| `timeout-minutes` | `10` | Time limit of the job. |

The output `checksums` is the text of the checksum file.

## Behaviour

| Ref | Result |
| --- | --- |
| Tag `vX.Y.Z` or `vX.Y.Z-<pre>` | The workflow makes a release with generated notes, the files and the checksum file. |
| Moving tag `vX` or `vX.Y` | No release. The job is green and a notice gives the reason. |
| All other refs | The job fails. |

Use a semantic version. A number cannot have a leading zero.
For example, `v1.2.3-rc.0` is valid, but `v1.2.3-rc.01` is not.

The job also fails in these cases:

- The input `artifact-name` is empty or contains only spaces.
- There is no artifact with the specified name, or the artifacts contain no files.
- Two files have the same name, or a file has the name of the checksum file.
- A file name has a character that is not a letter, a digit, `.`, `_`, `+` or `-`, or has a period at the start or the end.
  GitHub changes such names, and then the checksum file is incorrect.
- A release for the tag exists.

The release has no directories. The workflow uses each file in a subdirectory by its file name.

## Checksum file

Each line is `<sha256>  <file>`. The lines are in the sequence of the file names.
To check the files after a download, use this command:

```bash
sha256sum --check SHA256SUMS
```

## Limits

- The release uses `GITHUB_TOKEN`. Thus it does not start workflows with the trigger `release`.
- A file must be smaller than 2 GiB.

## Release tomiwu/actions

| Tag | Use |
| --- | --- |
| `vX.Y.Z` | One release. It never moves. Do not delete it or use it again. |
| `v1` | The moving major tag. It is on the commit of a tested release `v1.Y.Z`. Callers pin it. |

The workflow `.github/workflows/publish-release.yml` starts on a tag `vX.Y.Z` and creates the GitHub Release with generated notes.
It ignores `v1` and prerelease tags. It does not move `v1`. That is a manual step after the check of the release.

Run each tag command block below as one script in a clone of this repository. Set its values first.
The token or the SSH key must have write access to Contents. A tag from the `GITHUB_TOKEN` of a workflow does not start the release workflow.

### Release vX.Y.Z

1. Select the version. Compare the changes on `main` with the last release:

   | Change | Version |
   | --- | --- |
   | Correction only | Increase `Z`. |
   | New workflow, action or optional input | Increase `Y` and set `Z` to 0. |
   | Breaking change | See [When to make v2](#when-to-make-v2). |

2. Find the newest commit on `main` and its workflow runs. Continue only when all runs, also the self-tests, are green:

   ```bash
   set -euo pipefail
   git fetch origin main
   commit="$(git rev-parse origin/main)"
   echo "$commit"
   gh run list --repo tomiwu/actions --branch main --commit "$commit" --limit 100
   ```

3. Put the version tag on this commit:

   ```bash
   set -euo pipefail
   version=vX.Y.Z
   commit=COMMIT
   git tag "$version" "$commit"
   git push origin "refs/tags/$version"
   ```

4. Wait until the workflow `Publish release` is green. Then read the release and its notes:
   `gh release view vX.Y.Z --repo tomiwu/actions`.
5. Test the release. In a caller, open a draft pull request that changes `@v1` to `@vX.Y.Z`. Its job `gate` must be green.
   Then close the pull request.
   Before `v1.0.0`, no caller exists. For this release, the green self-tests on `main` are the test.
6. [Move v1](#move-v1).

If the release has an error, do not move `v1`. Correct the error and release the next `Z`.

### Move v1

Move `v1` only to a tested release that is compatible with the earlier `v1` releases.
The same commands make `v1` for the first release:

```bash
set -euo pipefail
major=v1
target=v1.Y.Z
git fetch --force --tags origin
previous="$(git rev-parse --quiet --verify "refs/tags/$major" || true)"
echo "previous commit of $major: ${previous:-none}"
git tag --force "$major" "$target^{commit}"
git push --force-with-lease="refs/tags/$major:$previous" origin "refs/tags/$major"
```

Keep the previous commit from the output. You need it to move `v1` back.
The push fails if a different person moved `v1` at the same time. Then examine the new position before you try again.

All callers of `@v1` use the new release from their next workflow run. Make sure that the next run of one caller is green.

### Move v1 back after a failure

Move `v1` back immediately when a release breaks a caller. Find the cause after that.

1. Run the commands of [Move v1](#move-v1) again. Set `target` to the previous commit.
   If you do not have the commit, set `target` to the last good release tag.
2. In each broken caller, select "Re-run all jobs". "Re-run failed jobs" uses the commit of the first attempt again.
3. Open an issue with the failure. Add a self-test that fails without the correction.
4. Keep the bad tag `vX.Y.Z`. Write in its release notes that callers must not use it.
5. Release the correction as the next `Z`. Then move `v1` to it.

### When to make v2

Make `v2` when a caller that is green on `v1` can become red without a change in the caller. Examples:

- An input, an output, a workflow or an action is removed or has a new name.
- An input becomes necessary, or its type changes.
- A job has a new name. This changes the name of the check in the caller.
- A workflow needs a new permission or a new secret from the caller.
- A default changes and can fail a project that was green, for example a lower `crap-threshold` or a new major version of a tool.

Put more than one breaking change in the same major release if possible. Then:

1. Write the necessary changes for callers in `docs/migration/`.
2. Change `@v1` to `@v2` in the documents.
3. Release `v2.0.0` and test it in a caller.
4. Run the commands of [Move v1](#move-v1) with `major=v2` and `target=v2.0.0`.

The tag `v1` stays on the last `v1.Y.Z` release. Dependabot proposes `v2` to the callers.
