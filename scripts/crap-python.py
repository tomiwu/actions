#!/usr/bin/env python3
"""Runs the coverage command and calculates the CRAP score of each Python function.

coverage.py supplies the executed lines. Radon supplies the complexity.
Use the Python of the project, because it has coverage.py and knows the syntax of the source files.
"""

import argparse
import ast
import fnmatch
import json
import math
import os
import re
import subprocess
import sys
from itertools import chain
from pathlib import Path

IGNORED_DIRECTORY = re.compile(r"\.|node_modules$|__pycache__$")
TEST_DIRECTORY = re.compile(r"tests?$")
# The file setup.py is a manifest.
NOT_MAIN_FILE = re.compile(r"(test_.*|.*_test|conftest|setup)\.py$")
OUTPUT_DIRECTORIES = ("build", "dist")
FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)


class CheckError(Exception):
    """The check cannot run."""


def main():
    options = parse_options()
    try:
        code, text = check(options)
    except (CheckError, OSError, RecursionError) as error:
        code, text = 2, f"crap: {error}"
    print(text)
    return code


def parse_options():
    parser = argparse.ArgumentParser(description="CRAP check for Python. An empty option selects the default.", allow_abbrev=False)
    parser.add_argument("--root", default=".", help="project directory")
    parser.add_argument("--threshold", default="", help="CRAP limit (default: 6)")
    parser.add_argument("--coverage-command", default="", help="command that writes the coverage data (default: pytest --cov)")
    parser.add_argument("--coverage-file", default="", help="data file of coverage.py (default: setting of coverage.py)")
    parser.add_argument("--source", action="append", default=[], help="directories with Python files (default: all files without tests)")
    return parser.parse_args()


def check(options):
    threshold = parse_threshold(options.threshold or "6")
    root = Path(options.root).resolve()
    environment = coverage_environment(options.coverage_file)
    collect_coverage(root, options.coverage_command, environment)
    files = find_sources(root, " ".join(options.source).split())
    functions = [function for file in files for function in find_functions(root, file)]
    if not functions:
        return 1, f"crap: the report is empty, {len(files)} Python file(s)"
    coverage = read_coverage(root, files, environment)
    return format_report(score_units(functions, coverage), threshold)


def parse_threshold(text):
    try:
        threshold = float(text)
    except ValueError:
        threshold = math.nan
    if not 0 < threshold < math.inf:
        raise CheckError(f'the threshold must be a finite number above 0, not "{text}"')
    return threshold


def coverage_environment(data_file):
    return {**os.environ, "COVERAGE_FILE": data_file} if data_file else None


def collect_coverage(root, command, environment):
    code = subprocess.run(["bash", "-eo", "pipefail", "-c", command or "pytest --cov"], cwd=root, env=environment).returncode
    if code != 0:
        raise CheckError(f"the coverage command failed with the exit code {code}")


def find_sources(root, directories):
    if directories:
        return sorted(set(chain.from_iterable(files_in_source(root, directory) for directory in directories)))
    return [file for file in python_files(root) if is_main_code(file.relative_to(root))]


def files_in_source(root, directory):
    if not (root / directory).is_dir():
        raise CheckError(f"there is no directory {directory}")
    return python_files(root / directory)


def python_files(directory):
    files = []
    for path, directories, names in os.walk(directory):
        directories[:] = [name for name in directories if not is_ignored(Path(path, name))]
        files += map(Path(path).joinpath, fnmatch.filter(names, "*.py"))
    return sorted(files)


def is_ignored(directory):
    """Hidden directories, packages and virtual environments do not contain source files of the project."""
    return bool(IGNORED_DIRECTORY.match(directory.name)) or (directory / "pyvenv.cfg").exists()


def is_main_code(file):
    directories = file.parts[:-1]
    if directories[:1] and directories[0] in OUTPUT_DIRECTORIES:
        return False
    return not NOT_MAIN_FILE.match(file.name) and not any(map(TEST_DIRECTORY.match, directories))


def find_functions(root, file):
    """Gives the path, the relative path, the name, the syntax tree and the own lines of each function in the file."""
    source = file.read_bytes()
    name = file.relative_to(root).as_posix() if file.is_relative_to(root) else str(file)
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError) as error:
        raise CheckError(f"cannot read {name}: {error}") from error
    lines = source.splitlines()
    return [(file, name, unit, node, own_lines(node, lines)) for unit, node in named_functions(tree)]


def named_functions(node, prefix=""):
    for child in ast.iter_child_nodes(node):
        is_function = isinstance(child, FUNCTIONS)
        if is_function:
            yield prefix + child.name, child
        is_scope = is_function or isinstance(child, ast.ClassDef)
        yield from named_functions(child, f"{prefix}{child.name}." if is_scope else prefix)


def own_lines(function, lines):
    """Gives the body lines of the function. The body lines of a nested function do not belong to the outer function."""
    nested = [node for node in ast.walk(function) if isinstance(node, FUNCTIONS) and node is not function]
    return body_lines(function, lines).difference(*(body_lines(node, lines) for node in nested))


def body_lines(function, lines):
    """Gives the lines that only a call executes. The import executes the line with `def`, also if it contains the body."""
    first = function.body[0]
    shares_line = bool(lines[first.lineno - 1][: first.col_offset].strip())
    return set(range(first.lineno + shares_line, function.end_lineno + 1))


def read_coverage(root, files, environment):
    """Gives the executed lines and the missing lines of each source file that is in the coverage data."""
    command = [sys.executable, "-m", "coverage", "json", "--fail-under=0", "-q", "-o", "-"]
    result = subprocess.run(command, cwd=root, env=environment, capture_output=True, text=True)
    if result.returncode != 0:
        raise CheckError(f"coverage.py cannot read the coverage data\n{result.stdout}{result.stderr}")
    report = parse_report(root, result.stdout)
    if not any(file.resolve() in report for file in files):
        raise CheckError("no Python file agrees with a source file in the coverage report")
    return report


def parse_report(root, text):
    try:
        return {
            (root / name).resolve(): (set(data["executed_lines"]), set(data["missing_lines"]))
            for name, data in json.loads(text)["files"].items()
        }
    except (ValueError, KeyError, TypeError, AttributeError) as error:
        raise CheckError(f"invalid coverage report: {error!r}") from error


def score_units(functions, coverage):
    visitor = load_radon()
    units = []
    for file, name, unit, node, lines in functions:
        ratio = covered_ratio(lines, *coverage.get(file.resolve(), (set(), set())))
        # Radon does not add the complexity of a nested function to the outer function.
        complexity = visitor.from_ast(node).functions[0].complexity
        score = complexity**2 * (1 - ratio) ** 3 + complexity
        units.append((score, f"complexity={complexity} coverage={ratio:.0%} {name}:{node.lineno} {unit}"))
    return units


def covered_ratio(lines, executed, missing):
    covered = len(lines & executed)
    return covered / (covered + len(lines & missing)) if covered else 0


def load_radon():
    script = Path(__file__).resolve().parent / "ensure-tool.sh"
    result = subprocess.run(["bash", str(script), "radon"], capture_output=True, text=True)
    if result.returncode != 0:
        raise CheckError(f"Radon is not available\n{result.stderr}")
    # Python can import the package file without an installation.
    sys.path.insert(0, result.stdout.strip())
    from radon.visitors import ComplexityVisitor

    return ComplexityVisitor


def format_report(units, threshold):
    failed = sum(score >= threshold for score, _ in units)
    lines = [
        f"{'FAIL' if score >= threshold else 'ok  '} {score:7.2f} {text}"
        for score, text in sorted(units, key=lambda unit: -unit[0])
    ]
    lines.append(f"crap: {len(units)} unit(s), {failed} with a score of {threshold:.15g} or more")
    return int(failed > 0), "\n".join(lines)


if __name__ == "__main__":
    sys.exit(main())
