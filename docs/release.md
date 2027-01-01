# Release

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
