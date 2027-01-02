# Swift

This document tells you how to use the Swift CI workflow, the setup action and the CRAP action.
The coverage comes from SwiftPM or Xcode. [Lizard](https://github.com/terryyin/lizard) measures the cyclomatic complexity.

## Reusable workflow

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/swift-ci.yml@v1
    with:
      working-directory: .
      crap-threshold: 6
```

The jobs are `format`, `lint`, `build`, `test` and `crap`.
Each job installs Swift, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `swift-version` | `"6.4.4"` | Swift version with three numbers. Empty: Swift of the runner. See [Runner](#runner). |
| `swift-sha256` | empty | Checksum of the Swift toolchain file. See [Tool versions](#tool-versions). |
| `xcode-version` | empty | Xcode version on a macOS runner, for example `"26.5"`. Empty: default Xcode of the runner. |
| `format-command` | `swift format lint --strict --recursive --parallel .` | Command of the job `format`. |
| `lint-command` | `swiftlint lint --strict` | Command of the job `lint`. See [SwiftLint](#swiftlint). |
| `build-command` | `swift build` | Command of the job `build`. |
| `test-command` | `swift test` | Command of the job `test`. |
| `coverage-command` | `swift test --enable-code-coverage` | Command that writes the coverage reports in the job `crap`. See [Coverage](#coverage). |
| `extra-setup-command` | empty | Command that runs after the setup in each job. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `crap-threshold` | `6` | CRAP limit. A unit fails when its score is equal to or more than the limit. |
| `crap-command` | empty | Command that replaces the shared CRAP script. It gets the limit in the variable `CRAP_THRESHOLD`. |
| `crap-report` | empty | Coverage reports or glob patterns, with a space between each item. Empty: `.build/debug/codecov/*.json`. |
| `crap-sources` | empty | Directories with the Swift files, with a space between each directory. Empty: see [Sources](#sources). |
| `swiftlint-version` | `"0.65.1"` | SwiftLint version. |
| `swiftlint-sha256` | empty | Checksum of the SwiftLint zip file. See [Tool versions](#tool-versions). |
| `lizard-version` | `"1.26.3"` | Lizard version. |
| `lizard-sha256` | empty | Checksum of the Lizard wheel file. See [Tool versions](#tool-versions). |
| `run-format` | `true` | Run the job `format`. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-build` | `true` | Run the job `build`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label of each job. See [Runner](#runner). |
| `timeout-minutes` | `20` | Time limit of each job. |

A command can have more than one line. It runs in `bash` and stops at the first error.
If you change `test-command`, examine `coverage-command` also. The default coverage command does not use `test-command`.

Signing and the release of an app stay in the caller. The workflow does not read secrets.

### Runner

The default is `ubuntu-24.04`. A Linux runner starts faster than a macOS runner, costs less in a private repository
and can have the exact Swift version.
Use `macos-latest` for a project that needs Xcode or a framework of Apple.

| Runner | Swift |
| --- | --- |
| Ubuntu 24.04 | If the runner does not have `swift-version`, the setup installs the toolchain from swift.org. The file is larger than 1 GB. |
| macOS | The selected Xcode supplies Swift. The setup does not install a toolchain. Set `swift-version: ""`. |
| Other Linux | The runner must supply Swift. Set `swift-version: ""`. |

If `swift-version` is not empty on macOS, the setup fails when the selected Xcode has a different Swift version.
The runner must have Python 3.8 or later for the job `crap`.

This caller has an Xcode project:

```yaml
with:
  runs-on: macos-latest
  swift-version: ""
  xcode-version: "26.5"
  build-command: xcodebuild build -scheme App -destination platform=macOS
  test-command: xcodebuild test -scheme App -destination platform=macOS
  coverage-command: >-
    xcodebuild test -scheme App -destination platform=macOS
    -enableCodeCoverage YES -resultBundlePath build/App.xcresult
  crap-report: build/App.xcresult
```

### SwiftLint

If `format-command` or `lint-command` starts `swiftlint`, the job installs the pinned version.

The default rules of swift-format and SwiftLint do not agree about the last comma in a list.
SwiftLint also reads the files that SwiftPM writes to `.build`. This `.swiftlint.yml` corrects the two problems:

```yaml
excluded:
  - .build
trailing_comma:
  mandatory_comma: true
```

### Tool versions

The scripts know the SHA-256 of the default version of Swift, SwiftLint and Lizard.
For a different version, set the version input and the checksum input. The files are:

- Swift: `swift-<version>-RELEASE-ubuntu24.04.tar.gz` on swift.org, or `swift-<version>-RELEASE-ubuntu24.04-aarch64.tar.gz` for an Arm runner.
- SwiftLint: `swiftlint_linux_amd64.zip`, `swiftlint_linux_arm64.zip` or `portable_swiftlint.zip` (macOS) in the GitHub release.
- Lizard: `lizard-<version>-py2.py3-none-any.whl` on PyPI.

## Setup action

```yaml
- uses: tomiwu/actions/swift/setup@v1
  with:
    swift-version: "6.4.4"
```

The inputs are `swift-version`, `swift-sha256` and `xcode-version`. They have the same meaning as in the workflow.
`node-version` (default `"24"`) selects the Node.js version for the scripts of this repository. It must be 24 or later.

The action `tomiwu/actions/swift/run@v1` runs the input `command` with the pinned SwiftLint.
Its other inputs are `working-directory`, `swiftlint-version` and `swiftlint-sha256`.

## CRAP action

Use this action after the setup action.

```yaml
- uses: tomiwu/actions/swift/crap@v1
  with:
    crap-threshold: 6
```

The inputs have the same names, defaults and meanings as in the workflow.

### Coverage

| Report | Format | Coverage of a unit |
| --- | --- | --- |
| SwiftPM | JSON file of `llvm-cov export`. `swift test --enable-code-coverage` writes it. | Ratio of covered regions. A region is a part of the code without a branch. |
| Xcode | `.xcresult` bundle, or a JSON file of `xcrun xccov view --archive --json` | Ratio of covered lines |

- To use an existing report, set `coverage-command: "true"`.
- If there is more than one report, the best result of each line counts.
- The report must come from the same checkout directory, because it contains absolute paths.
- `xcodebuild` fails if the result bundle exists. Before you run the command again on your computer, remove the bundle.

### Sources

The default sources are all `.swift` files in the project. The script ignores:

- `Package.swift` and `Package@swift-<version>.swift`
- Directories with a name that ends with `Tests`
- Hidden directories, `DerivedData`, `Pods`, `Carthage`, `node_modules` and the directory `build` in the project directory

For a different structure, set `crap-sources`. In these directories, the script ignores only `.build` and `node_modules`.

### Result

The check scores each function, initializer, `deinit`, `subscript`, computed property, accessor and property observer with a body.
Code in a closure belongs to the function that contains it. Code outside a function is not a unit.
Each `if`, `guard`, `for`, `while`, `catch`, `case`, `?:`, `&&` and `||` adds 1 to the complexity. The operator `??` adds nothing.

- A unit that is not in the report counts as not covered. For example, this occurs for code in `#if os(Windows)` on Linux.
- The comment `#lizard forgives` in a function removes this function from the check. Look for this comment in reviews.

| Exit code | Meaning |
| --- | --- |
| 0 | All scores are below the limit. |
| 1 | A score is equal to or more than the limit, or there are no units. |
| 2 | The check cannot run, for example because a test failed or there is no coverage report. |

## Local gate

The same scripts run outside GitHub Actions. They need Swift, Python 3.8 or later, `unzip` and Node.js 24 or later. They need no npm packages.

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
swift format lint --strict --recursive --parallel .
bash ../actions/scripts/run-swift.sh "swiftlint lint --strict"
swift build
swift test
bash ../actions/scripts/crap-swift.sh --threshold 6
```

| Option of `crap-swift.sh` | Default | Meaning |
| --- | --- | --- |
| `--threshold` | `6` | CRAP limit. |
| `--root` | `.` | Project directory. |
| `--coverage-command` | `swift test --enable-code-coverage` | Command that writes the coverage reports. |
| `--report` | `.build/debug/codecov/*.json` | Reports or glob patterns. You can use this option more than one time. |
| `--source` | all Swift files without tests | Directories with Swift files. You can use this option more than one time. |

The variables `SWIFTLINT_VERSION` and `LIZARD_VERSION` select different tool versions.
Set `SWIFTLINT_SHA256` or `LIZARD_SHA256` also.
