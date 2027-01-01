# Scala

This document tells you how to use the Scala CI workflow, the setup action and the CRAP action.
The CRAP tool is [crap4s](https://github.com/tomiwu/crap4s). It supports Scala 3 only.

## Reusable workflow

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/scala-ci.yml@v1
    with:
      working-directory: .
      crap-threshold: 6
```

The jobs are `format`, `lint`, `test` and `crap`.
Each job installs the JDK and the build tool, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `scala-version` | `"3.10.1"` | Scala version for Scala CLI. It replaces the version in the project. Empty: version of the project. |
| `java-version` | `"25"` | Java version (Temurin). |
| `scala-cli-version` | `"1.20.0"` | Scala CLI version. |
| `scala-cli-sha256` | empty | Checksum of the Scala CLI release file. See [Tool versions](#tool-versions). |
| `build-tool` | `scala-cli` | `scala-cli`, `sbt` or `mill`. It selects the default commands. |
| `format-command` | empty | Command of the job `format`. Empty: default of the build tool. |
| `lint-command` | empty | Command of the job `lint`. Empty: default of the build tool. |
| `test-command` | empty | Command of the job `test`. Empty: default of the build tool. |
| `coverage-command` | empty | Command that makes the crap4s data in the job `crap`. Empty: default of the build tool. |
| `extra-setup-command` | empty | Command that runs after the setup in each job. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `crap-threshold` | `6` | CRAP limit. A unit fails when its score is equal to or more than the limit. |
| `crap4s-version` | `v0.2.1` | Release tag of crap4s. |
| `crap4s-sha256` | empty | Checksum of the crap4s release file. See [Tool versions](#tool-versions). |
| `crap-command` | empty | Command that replaces the shared CRAP script. It gets the limit in the variable `CRAP_THRESHOLD`. |
| `crap-tasty` | empty | Directories with the TASTy files, with a space between each directory. Empty: find the main classes. |
| `crap-coverage` | empty | Directories with the coverage data, with a space between each directory. Empty: `target/crap/coverage`. |
| `crap-classpath-file` | empty | File with the classpath of the dependencies. Empty: `target/crap/classpath.txt`. |
| `run-format` | `true` | Run the job `format`. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label of each job. |
| `timeout-minutes` | `20` | Time limit of each job. |

A command can have more than one line. It runs in `bash` and stops at the first error.
If you change `test-command`, examine `coverage-command` also. The default coverage command does not use `test-command`.

### Default commands

| Task | `scala-cli` | `sbt` | `mill` |
| --- | --- | --- | --- |
| `format` | `scala-cli fmt --check .` | `sbt "; scalafmtCheckAll; scalafmtSbtCheck"` | `./mill mill.scalalib.scalafmt/checkFormatAll` |
| `lint` | `scala-cli --power fix --check .` | `sbt "scalafixAll --check"` | `./mill __.fix --check` |
| `test` | `scala-cli test .` | `sbt test` | `./mill __.test` |

- Scala CLI also gets `--scala-version` for `lint`, `test` and the coverage command.
  The commands of sbt and Mill use the Scala version of the build. Your own commands can read the variable `SCALA_VERSION`.
- The Scala CLI lint needs the file `.scalafix.conf` with a minimum of one rule.
- The Scala CLI lint wants an empty line at the end of `project.scala`, but scalafmt removes that line.
  Exclude the file in `.scalafmt.conf`: `project.excludePaths = ["glob:**/project.scala"]`.
- sbt needs the plugins sbt-scalafmt and sbt-scalafix for `format` and `lint`.
- Mill needs the launcher `./mill` in the project. `lint` needs the plugin mill-scalafix.

If the project does not have a plugin, set `run-format` or `run-lint` to `false`.

### Tool versions

The scripts know the SHA-256 of the default version of Scala CLI and crap4s.
For a different version, set the version input and the checksum input.
The release page on GitHub shows the checksum of each file:

- Scala CLI on a Linux x64 runner: `scala-cli-x86_64-pc-linux.gz`.
- crap4s: `crap4s`.

For sbt, the setup uses the `sbt` command of the runner, or installs a pinned launcher.
The launcher gets the sbt version from `project/build.properties`.

## Setup action

```yaml
- uses: tomiwu/actions/scala/setup@v1
  with:
    java-version: "25"
```

The inputs are `java-version`, `build-tool`, `scala-cli-version` and `scala-cli-sha256`. They have the same meaning as in the workflow.
`node-version` (default `"24"`) selects the Node.js version for the scripts of this repository. It must be 24 or later.

The action `tomiwu/actions/scala/run@v1` runs one task of the table above.
Its inputs are `task`, `command`, `working-directory`, `build-tool` and `scala-version`.

## CRAP action

Use this action after the setup action.

```yaml
- uses: tomiwu/actions/scala/crap@v1
  with:
    crap-threshold: 6
```

The inputs have the same names, defaults and meanings as in the workflow.
To use existing data, set `coverage-command: "true"`.

### Coverage data

The default coverage command cleans the build, compiles with `-coverage-out`, runs the tests and writes these files:

| Path | Contents |
| --- | --- |
| `target/crap/coverage` | Coverage data of the compiler and the tests |
| `target/crap/classpath.txt` | Classpath of the dependencies |
| `target/crap/classes` | Main classes (Scala CLI only) |

Add `target/` to `.gitignore`.

- **sbt**: the command adds the options to `ThisBuild / scalacOptions`.
  Thus a project must use `scalacOptions ++=`. A project with `scalacOptions :=` does not get the options.
  The default command supports sbt 1. For sbt 2, set `coverage-command`.
- **Mill**: a command cannot change `scalacOptions`. Add the options to each module in `build.mill`:

  ```scala
  def scalacOptions = Task {
    Seq(
      s"-coverage-out:${mill.api.BuildCtx.workspaceRoot}/target/crap/coverage",
      s"-sourceroot:${mill.api.BuildCtx.workspaceRoot}"
    )
  }
  ```

  The check ignores a module with the name `test`. For a different test module name, set `crap-tasty`.

### Result

| Exit code | Meaning |
| --- | --- |
| 0 | All scores are below the limit. |
| 1 | A score is equal to or more than the limit, or there are no units. |
| 2 | The check cannot run, for example because there are no TASTy files or no coverage data. |

crap4s fails only when a score is **above** its own threshold.
Thus the script gives crap4s the largest number below `crap-threshold`. A score that is equal to the limit fails.

## Local gate

The same scripts run outside GitHub Actions. They need Java, the build tool and Node.js 24 or later. They need no npm packages.

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
bash ../actions/scripts/run-scala.sh format
bash ../actions/scripts/run-scala.sh lint
bash ../actions/scripts/run-scala.sh test
bash ../actions/scripts/run-scala.sh coverage
bash ../actions/scripts/crap-scala.sh --threshold 6
```

`run-scala.sh` reads the variables `BUILD_TOOL`, `SCALA_VERSION` and `COMMAND`.
If `SCALA_VERSION` is empty, Scala CLI uses the version of the project.
`BUILD_TOOL=scala-cli bash ../actions/scripts/install-scala.sh` downloads the build tool and shows its directory.

| Option of `crap-scala.sh` | Default | Meaning |
| --- | --- | --- |
| `--threshold` | `6` | CRAP limit. |
| `--root` | `.` | Project directory. |
| `--build-tool` | `scala-cli` | Build tool. It selects where the script looks for TASTy files. |
| `--tasty` | main classes of the build tool | Directories with TASTy files. You can use this option more than one time. |
| `--coverage` | `target/crap/coverage` | Directories with coverage data. You can use this option more than one time. |
| `--classpath-file` | `target/crap/classpath.txt` | File with the classpath. |

The variables `CRAP4S_VERSION` and `CRAP4S_SHA256` select a different crap4s release.
