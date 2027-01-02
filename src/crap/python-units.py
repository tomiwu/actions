"""Reads a JSON list of files and prints the functions in these files as JSON. Radon must be in PYTHONPATH."""

import ast
import json
import sys

from radon.visitors import ComplexityVisitor

FUNCTIONS = (ast.FunctionDef, ast.AsyncFunctionDef)


def named_functions(node, prefix=""):
    for child in ast.iter_child_nodes(node):
        is_function = isinstance(child, FUNCTIONS)
        if is_function:
            yield prefix + child.name, child
        is_scope = is_function or isinstance(child, ast.ClassDef)
        yield from named_functions(child, f"{prefix}{child.name}." if is_scope else prefix)


def body_lines(function, lines):
    """The import executes the line with `def`, also if it contains the body. Thus only the lines after it count."""
    first = function.body[0]
    shares_line = bool(lines[first.lineno - 1][: first.col_offset].strip())
    return set(range(first.lineno + shares_line, function.end_lineno + 1))


def own_lines(function, lines):
    nested = [node for node in ast.walk(function) if isinstance(node, FUNCTIONS) and node is not function]
    return body_lines(function, lines).difference(*(body_lines(node, lines) for node in nested))


def units(file):
    with open(file, "rb") as stream:
        source = stream.read()
    try:
        tree = ast.parse(source)
    except (SyntaxError, ValueError) as error:
        sys.exit(f"cannot read {file}: {error}")
    lines = source.splitlines()
    for name, node in named_functions(tree):
        complexity = ComplexityVisitor.from_ast(node).functions[0].complexity
        yield {"file": file, "name": name, "line": node.lineno, "complexity": complexity, "lines": sorted(own_lines(node, lines))}


json.dump([unit for file in json.load(sys.stdin) for unit in units(file)], sys.stdout)
