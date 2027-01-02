"""Reads a JSON list of files and prints the functions in these files as JSON. Lizard must be in PYTHONPATH."""
import json
import sys

import lizard

units = [
    {"file": file, "name": unit.name, "line": unit.start_line, "end": unit.end_line, "complexity": unit.cyclomatic_complexity}
    for file in json.load(sys.stdin)
    for unit in lizard.analyze_file(file).function_list
]
json.dump(units, sys.stdout)
