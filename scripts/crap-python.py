#!/usr/bin/env python3
"""Runs the CRAP check for Python. Use the Python of the project: the check runs coverage.py and Radon with it."""

import os
import sys
from pathlib import Path

check = Path(__file__).resolve().parent.parent / "src/crap/python.ts"
os.environ["CRAP_PYTHON"] = sys.executable
os.execvp("node", ["node", str(check), *sys.argv[1:]])
