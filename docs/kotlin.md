# Kotlin

This document tells you how to use the Kotlin CI workflow, the setup action and the CRAP action.
The coverage tool is [JaCoCo](https://www.jacoco.org/jacoco/). [Lizard](https://github.com/terryyin/lizard) measures the cyclomatic complexity.

## Reusable workflow

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/kotlin-ci.yml@v1
    with:
      working-directory: .
      crap-threshold: 6
```

The jobs are `format`, `lint`, `build`, `test` and `crap`.
Each job installs the JDK, prepares Gradle, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `java-version` | `"25"` | Java version (Temurin). |
| `gradle-version` | empty | Gradle version, for example `"9.9.4"`. Empty: Gradle wrapper of the project. See [Gradle](#gradle). |
| `gradle-cache-provider` | `basic` | Cache of `gradle/actions/setup-gradle`: `basic`, `enhanced` or `external`. See [Gradle](#gradle). |
| `format-command` | `ktlint` | Command of the job `format`. See [ktlint and detekt](#ktlint-and-detekt). |
| `lint-command` | `detekt` | Command of the job `lint`. See [ktlint and detekt](#ktlint-and-detekt). |
| `build-command` | `./gradlew assemble` | Command of the job `build`. |
| `test-command` | `./gradlew test` | Command of the job `test`. |
| `coverage-command` | `./gradlew test jacocoTestReport` | Command that writes the JaCoCo XML reports in the job `crap`. See [Coverage](#coverage). |
| `extra-setup-command` | empty | Command that runs after the setup in each job. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `crap-threshold` | `6` | CRAP limit. A unit fails when its score is equal to or more than the limit. |
| `crap-command` | empty | Command that replaces the shared CRAP script. It gets the limit in the variable `CRAP_THRESHOLD`. |
| `crap-report` | empty | JaCoCo XML reports or glob patterns, with a space between each item. Empty: all XML files below `build/reports/jacoco` of each module. |
| `crap-sources` | empty | Directories with the Kotlin files, with a space between each directory. Empty: see [Sources](#sources). |
| `ktlint-version` | `"2.0.0"` | ktlint version. |
| `ktlint-sha256` | empty | Checksum of the ktlint release file. See [Tool versions](#tool-versions). |
| `detekt-version` | `"1.23.8"` | detekt version. |
| `detekt-sha256` | empty | Checksum of the detekt JAR file. See [Tool versions](#tool-versions). |
| `lizard-version` | `"1.26.3"` | Lizard version. |
| `lizard-sha256` | empty | Checksum of the Lizard wheel file. See [Tool versions](#tool-versions). |
| `run-format` | `true` | Run the job `format`. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-build` | `true` | Run the job `build`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label of each job. The runner must have Python 3.8 or later for the job `crap`. |
| `timeout-minutes` | `20` | Time limit of each job. |

A command can have more than one line. It runs in `bash` and stops at the first error.
If you change `test-command`, examine `coverage-command` also. The default coverage command does not use `test-command`.

Signing and the release of an APK file stay in the caller. The workflow does not read secrets.

### Gradle

The default commands use the Gradle wrapper `./gradlew` of the project. The setup fails when a wrapper JAR file is not an official file.
If the project has no wrapper, set `gradle-version` and use the command `gradle`:

```yaml
with:
  gradle-version: "9.9.4"
  build-command: gradle assemble
  test-command: gradle test
  coverage-command: gradle test jacocoTestReport
```

The cache provider `basic` is open source. The provider `enhanced` is a commercial component of Gradle.
Read its licence before you use it in a private repository.

### ktlint and detekt

The commands `ktlint` and `detekt` need no Gradle plugin. If `format-command` or `lint-command` starts one of them,
the job installs the pinned version. You can add options:

```yaml
with:
  lint-command: detekt --build-upon-default-config --config detekt.yml
```

To use the Gradle plugins of the project, set for example `format-command: ./gradlew ktlintCheck` and `lint-command: ./gradlew detekt`.

### Tool versions

The scripts know the SHA-256 of the default version of ktlint, detekt and Lizard.
For a different version, set the version input and the checksum input. The files are:

- ktlint: `ktlint` in the GitHub release.
- detekt: `detekt-cli-<version>-all.jar` in the GitHub release.
- Lizard: `lizard-<version>-py2.py3-none-any.whl` on PyPI.

## Setup action

```yaml
- uses: tomiwu/actions/kotlin/setup@v1
  with:
    java-version: "25"
```

The inputs are `java-version`, `gradle-version` and `gradle-cache-provider`. They have the same meaning as in the workflow.
`node-version` (default `"24"`) selects the Node.js version for the scripts of this repository. It must be 24 or later.

The action `tomiwu/actions/kotlin/run@v1` runs the input `command` with the pinned ktlint and detekt.
Its other inputs are `working-directory`, `ktlint-version`, `ktlint-sha256`, `detekt-version` and `detekt-sha256`.

## CRAP action

Use this action after the setup action.

```yaml
- uses: tomiwu/actions/kotlin/crap@v1
  with:
    crap-threshold: 6
```

The inputs have the same names, defaults and meanings as in the workflow.

### Coverage

The project must apply the JaCoCo plugin and write an XML report. Add this to `build.gradle.kts` of each module:

```kotlin
plugins {
    jacoco
}

tasks.jacocoTestReport {
    dependsOn(tasks.test)
    reports.xml.required = true
}
```

- For an Android project, set `coverage-command` to the tasks that write the JaCoCo XML report, and set `crap-report` to this report.
- To use an existing report, set `coverage-command: "true"`.
- If there is more than one report for a module, the best result of each line counts.
- A report in the module of the source file has priority. If you want only the aggregated report, set `crap-report`.

### Sources

The default sources are the `.kt` files in `src/<source set>/kotlin` and `src/<source set>/java` of each module.
The script ignores `build/`, `buildSrc/`, hidden directories and each source set with a name that starts with `test` or ends with `Test`.
For a different structure, set `crap-sources`.

### Result

The check scores each function, getter and setter with a body. It does not score constructors, `init` blocks and property initializers.
Each `if`, `for`, `while`, `catch`, `&&`, `||`, `?:` and each `when` branch without `else` adds 1 to the complexity.
The coverage is the ratio of covered bytecode instructions in the lines of the unit.

- A unit that is not in the report counts as not covered. For example, this occurs when a module has no tests.
- JaCoCo does not see calls of an `inline` function, because the compiler copies its code to the caller.
  Thus an `inline` function counts as not covered.
- The annotation `@Suppress` has no effect. The comment `#lizard forgives` in a function removes this function from the check.
  Look for this comment in reviews.

| Exit code | Meaning |
| --- | --- |
| 0 | All scores are below the limit. |
| 1 | A score is equal to or more than the limit, or there are no units. |
| 2 | The check cannot run, for example because a test failed or there is no coverage report. |

## Local gate

The same scripts run outside GitHub Actions. They need Java, Python 3.8 or later and Node.js 24 or later. They need no npm packages.

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
bash ../actions/scripts/run-kotlin.sh ktlint
bash ../actions/scripts/run-kotlin.sh detekt
./gradlew assemble
./gradlew test
bash ../actions/scripts/crap-kotlin.sh --threshold 6
```

| Option of `crap-kotlin.sh` | Default | Meaning |
| --- | --- | --- |
| `--threshold` | `6` | CRAP limit. |
| `--root` | `.` | Project directory. |
| `--coverage-command` | `./gradlew test jacocoTestReport` | Command that writes the JaCoCo XML reports. |
| `--report` | `build/reports/jacoco` of each module | Reports or glob patterns. You can use this option more than one time. |
| `--source` | main source sets of each module | Directories with Kotlin files. You can use this option more than one time. |

The variables `KTLINT_VERSION`, `DETEKT_VERSION` and `LIZARD_VERSION` select different tool versions.
Set `KTLINT_SHA256`, `DETEKT_SHA256` or `LIZARD_SHA256` also.
