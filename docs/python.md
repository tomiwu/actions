# Python

This document tells you how to use the Python CI workflow, the setup action and the CRAP action.
The coverage comes from [coverage.py](https://coverage.readthedocs.io). [Radon](https://radon.readthedocs.io) measures the cyclomatic complexity.

## Reusable workflow

```yaml
jobs:
  ci:
    uses: tomiwu/actions/.github/workflows/python-ci.yml@v1
    with:
      working-directory: .
      crap-threshold: 6
```

The jobs are `format`, `lint`, `test` and `crap`.
Each job installs the project, runs `extra-setup-command` and then runs its command.
The workflow needs only the permission `contents: read`.

All inputs are optional.

| Input | Default | Meaning |
| --- | --- | --- |
| `working-directory` | `.` | Project directory in the caller. All commands run in it. |
| `python-version` | `"3.15"` | Python version. Write it in quotation marks. Empty: see [Python version](#python-version). |
| `package-manager` | `uv` | `uv` or `pip`. |
| `install-command` | empty | Install command. Empty: see [Setup action](#setup-action). |
| `format-command` | `ruff format --check` | Command of the job `format`. |
| `lint-command` | `ruff check` | Command of the job `lint`. |
| `test-command` | `pytest` | Command of the job `test`. |
| `coverage-command` | `pytest --cov` | Command that writes the coverage data in the job `crap`. See [Coverage](#coverage). |
| `extra-setup-command` | empty | Command that runs after the install in each job. |
| `extra-command` | empty | Command that runs after the tests in the job `test`. |
| `crap-threshold` | `6` | CRAP limit. A unit fails when its score is equal to or more than the limit. |
| `crap-command` | empty | Command that replaces the shared CRAP script. It gets the limit in the variable `CRAP_THRESHOLD`. |
| `crap-sources` | empty | Directories with the Python files, with a space between each directory. Empty: see [Sources](#sources). |
| `coverage-file` | empty | Data file of coverage.py. Empty: setting of coverage.py, usually `.coverage`. |
| `uv-version` | `"0.14.0"` | uv version. |
| `uv-sha256` | empty | Checksum of the uv release file. See [Tool versions](#tool-versions). |
| `radon-version` | `"6.0.1"` | Radon version. |
| `radon-sha256` | empty | Checksum of the Radon wheel file. See [Tool versions](#tool-versions). |
| `run-format` | `true` | Run the job `format`. |
| `run-lint` | `true` | Run the job `lint`. |
| `run-crap` | `true` | Run the job `crap`. |
| `runs-on` | `ubuntu-24.04` | Runner label of each job. The runner must have Linux or macOS. |
| `timeout-minutes` | `20` | Time limit of each job. |

A command can have more than one line. It runs in `bash` and stops at the first error.
If you change `test-command`, examine `coverage-command` also. The default coverage command does not use `test-command`.

### Tool versions

ruff, pytest, pytest-cov and coverage.py are packages of the project. The project sets their versions.
For example, this is a part of `pyproject.toml` for uv:

```toml
[dependency-groups]
dev = ["coverage==7.18.1", "pytest==9.2.0", "pytest-cov==7.1.0", "ruff==0.17.8"]
```

The scripts know the SHA-256 of the default version of uv and Radon.
For a different version, set the version input and the checksum input. The files are:

- uv: `uv-<platform>.tar.gz` in the GitHub release, for example `uv-x86_64-unknown-linux-gnu.tar.gz`.
- Radon: `radon-<version>-py2.py3-none-any.whl` on PyPI.

## Setup action

```yaml
- uses: tomiwu/actions/python/setup@v1
  with:
    package-manager: pip
```

The inputs are `python-version`, `package-manager`, `working-directory`, `install-command`, `uv-version` and `uv-sha256`.
They have the same defaults as in the workflow.
`node-version` (default `"24"`) selects the Node.js version for the scripts of this repository. It must be 24 or later.

| Package manager | Default install command | Necessary file |
| --- | --- | --- |
| `uv` | `uv sync --locked` | `uv.lock` that agrees with `pyproject.toml` |
| `pip` | `pip install -r requirements.txt` | `requirements.txt` with the packages for the checks also |

The packages are in a virtual environment. For pip, the action makes the environment `.venv` in the project directory.
The next steps get the commands of the environment on `PATH`. Thus `pytest` and `uv run pytest` start the same program.
For uv, the next steps get `uv` and `uvx` also.

### Python version

If `python-version` is empty, the result depends on the package manager:

- uv selects the version from `.python-version` or `requires-python`. If the runner does not have this version, uv downloads it.
- pip uses the command `python3` of the runner.

If `python-version` is not empty, it has priority over the file `.python-version`.

To test more than one version, use a matrix in the caller:

```yaml
jobs:
  ci:
    strategy:
      matrix:
        python-version: ["3.14", "3.15"]
    uses: tomiwu/actions/.github/workflows/python-ci.yml@v1
    with:
      python-version: ${{ matrix.python-version }}
```

## CRAP action

Use this action after the setup action.

```yaml
- uses: tomiwu/actions/python/crap@v1
  with:
    crap-threshold: 6
```

The inputs `working-directory`, `coverage-command`, `crap-threshold`, `crap-command`, `crap-sources`, `coverage-file`,
`radon-version` and `radon-sha256` have the same defaults and meanings as in the workflow.

### Coverage

The coverage of a unit is the ratio of executed lines in its body.

- The default command needs pytest-cov. Without pytest-cov, set `coverage-command: coverage run -m pytest`.
- To use existing data, set `coverage-command: "true"`.
- `coverage-file` sets the variable `COVERAGE_FILE` for the coverage command and for the check.
- If the tests write more than one data file, add `coverage combine` to the coverage command.
- The limit `fail_under` of coverage.py does not stop the check. But pytest-cov uses this limit, and then the coverage command fails.

### Sources

The default sources are all `.py` files in the project. The script ignores:

- Directories with the name `test` or `tests`
- `test_*.py`, `*_test.py`, `conftest.py` and `setup.py`
- Hidden directories, virtual environments, `node_modules`, and the directories `build` and `dist` in the project directory

For a different structure, set `crap-sources`. In these directories, the script ignores only hidden directories,
virtual environments, `node_modules` and `__pycache__`.

### Result

The check scores each function, method and nested function. Code outside a function is not a unit.
A `lambda` belongs to the function that contains it.
These items add 1 to the complexity: `if`, `if` expression, `for`, `while`, `except`, `assert`, comprehension, `if` in a comprehension,
`else` of a loop or a `try`, `case` without `_`, and each `and` and `or`.

- Radon does not count `except*`.
- A file that is not in the coverage data is not covered. This includes files that the coverage settings omit.
- Code with `# pragma: no cover` is not covered. The comment does not remove a function from the check.
- A body on the same line as `def` is not covered, because the import executes this line. `ruff format` moves the body to its own line.

| Exit code | Meaning |
| --- | --- |
| 0 | All scores are below the limit. |
| 1 | A score is equal to or more than the limit, or there are no units. |
| 2 | The check cannot run, for example because a test failed or there is no coverage data. |

## Local gate

The same script runs outside GitHub Actions. It needs the Python of the project and Node.js 24 or later. It needs no npm packages.
Run it in the environment of the project, because it uses coverage.py from this environment:

```bash
git clone --depth 1 --branch v1 https://github.com/tomiwu/actions.git ../actions
uv sync --locked
uv run ruff format --check
uv run ruff check
uv run pytest
uv run python3 ../actions/scripts/crap-python.py --threshold 6
```

| Option | Default | Meaning |
| --- | --- | --- |
| `--threshold` | `6` | CRAP limit. |
| `--root` | `.` | Project directory. |
| `--coverage-command` | `pytest --cov` | Command that writes the coverage data. |
| `--coverage-file` | setting of coverage.py | Data file of coverage.py. |
| `--source` | all Python files without tests | Directories with Python files. You can use this option more than one time. |

The variable `RADON_VERSION` selects a different Radon version. Set `RADON_SHA256` also.
