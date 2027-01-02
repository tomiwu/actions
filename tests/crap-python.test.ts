import { existsSync, mkdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { runPythonCrap } from "../src/crap/python.ts";
import { makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const SCRIPT = join(repoRoot, "scripts/crap-python.py");
const SOURCE = "src/sample.py";
const DATA = ".coverage";

// The data file of these tests is the JSON report. Thus the tests need no coverage.py.
const COVERAGE = `import os, sys
if sys.argv[1:] != ["json", "--fail-under=0", "-q", "-o", "-"]:
    sys.exit(f"bad arguments: {sys.argv}")
file = os.environ.get("COVERAGE_FILE", ".coverage")
if not os.path.exists(file):
    sys.exit("No data to report.")
print(open(file).read())
`;

/** Makes a report in the format of `coverage json`. Each file has its executed lines and its missing lines. */
function report(files: Record<string, [executed: number[], missing: number[]]>) {
  return JSON.stringify({ files: Object.fromEntries(Object.entries(files).map(([file, [executed_lines, missing_lines]]) =>
    [file, { executed_lines, missing_lines, excluded_lines: [] }])) });
}

const environment = (extra: Record<string, string> = {}) => ({ PYTHONPATH: makeRepo({ "coverage.py": COVERAGE }), ...extra });

beforeEach(() => {
  for (const name of ["RADON_VERSION", "RADON_SHA256", "COVERAGE_FILE", "CRAP_PYTHON"]) vi.stubEnv(name, undefined);
  vi.stubEnv("PYTHONPATH", environment().PYTHONPATH);
  return () => vi.unstubAllEnvs();
});

/** Runs the check in the project. The coverage data exists before the check. */
function crap(files: Record<string, string>, args: string[] = [], root = makeRepo(files)) {
  return runPythonCrap(["--root", root, "--coverage-command=true", ...args]);
}

const FOUR = `def four(x):
    if x < 1:
        return 1
    if x < 2:
        return 2
    return 3 if x < 3 else 4


`;
const TWO = "def two(x):\n    return 1 if x < 0 else 2\n";

const single = (source: string, executed: number[], missing: number[], args: string[] = []) =>
  crap({ [SOURCE]: source, [DATA]: report({ [SOURCE]: [executed, missing] }) }, args);

test.each([
  ["a unit with the score 4 and the default limit", true, [], 0, "crap: 2 unit(s), 0 with a score of 6 or more"],
  ["a unit with the score 6 and the default limit", false, [], 1, "crap: 2 unit(s), 1 with a score of 6 or more"],
  ["a limit above the score", false, ["--threshold", "6.01"], 0, "crap: 2 unit(s), 0 with a score of 6.01 or more"],
  ["a limit equal to the score", true, ["--threshold", "4"], 1, "crap: 2 unit(s), 1 with a score of 4 or more"],
])("%s", (_name, covered, args, code, summary) => {
  const lines = [1, 2, 3, 4, 5, 6, 9];
  const result = covered ? single(FOUR + TWO, [...lines, 10], [], args) : single(FOUR + TWO, lines, [10], args);
  expect(result.text).toContain(summary);
  expect(result.code).toBe(code);
});

test("the coverage is the ratio of executed lines in the body, and the line with def does not count", () => {
  const { text } = single(FOUR, [1, 2, 3, 4], [5, 6]);
  expect(text).toMatch(/ok +5\.02 complexity=4 coverage=60% src\/sample\.py:1 four/);
});

test("a body on the line of def is not covered, because the import executes this line", () => {
  const source = "def one(a): return 1 if a else 2\ndef long(\n    a,\n): return [\n    1 if a else 2\n]\n";
  const { text, code } = single(source, [1, 2], []);
  expect(text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% .*:1 one/);
  expect(text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% .*:2 long/);
  expect(code).toBe(1);
});

test("methods, async functions and nested functions are units with their own lines and complexity", () => {
  const source = `class A:
    async def outer(self):
        @staticmethod
        def inner(x):
            return x or 1

        class B:
            def deep(self):
                return [x for x in self if x]

        return inner


if True:
    def conditional(): return 1
`;
  const { text } = single(source, [1, 2, 3, 4, 7, 8, 11, 14, 15], [5, 9]);
  expect(text).toMatch(/complexity=1 coverage=100% .*:2 A\.outer$/m);
  expect(text).toMatch(/complexity=2 coverage=0% .*:4 A\.outer\.inner$/m);
  expect(text).toMatch(/complexity=3 coverage=0% .*:8 A\.outer\.B\.deep$/m);
  expect(text).toMatch(/complexity=1 coverage=0% .*:15 conditional$/m);
  expect(text).toContain("crap: 4 unit(s), 2 with");
});

test("a file that is not in the report and excluded code are not covered", () => {
  const files = { [SOURCE]: FOUR, "src/other.py": TWO, "src/excluded.py": TWO };
  const result = crap({ ...files, [DATA]: report({ [SOURCE]: [[1, 2, 3, 4, 5, 6], []], "src/excluded.py": [[], []] }) });
  expect(result.code).toBe(1);
  expect(result.text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% src\/other\.py:1 two/);
  expect(result.text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% src\/excluded\.py:1 two/);
});

const unit = "def a():\n    pass\n";
const covered: [number[], number[]] = [[1, 2], []];
const scored = (text: string) => Array.from(text.matchAll(/% (.*):1 a$/gm), ([, file]) => file).sort();

test("the default sources are all Python files without tests, environments and build output", () => {
  const main = ["a.py", "src/pkg/b.py", "pkg/build/c.py", "pkg/latest_data.py", "testing/d.py"];
  const other = [
    "setup.py", "conftest.py", "tests/e.py", "pkg/test/f.py", "pkg/test_g.py", "pkg/g_test.py", ".venv/h.py", ".nox/i.py",
    "env/lib/j.py", "build/lib/k.py", "dist/l.py", "node_modules/m/m.py",
  ];
  const files = Object.fromEntries([...main, ...other].map((file) => [file, unit]));
  const { text, code } = crap({ ...files, "env/pyvenv.cfg": "", [DATA]: report({ "a.py": covered }) });
  expect(code, text).toBe(0);
  expect(scored(text)).toEqual(main.sort());
});

test("a caller can set the sources and the data file", () => {
  const files = { "code/tests/a.py": unit, "more/b.py": unit, "src/c.py": unit, "code/.venv/d.py": unit };
  const data = { "out/data": report({ "code/tests/a.py": covered, "more/b.py": covered }) };
  const command = '--coverage-command=test "$COVERAGE_FILE" = out/data';
  const { text, code } = crap({ ...files, ...data }, ["--source", "code more", "--source=code/tests", "--coverage-file", "out/data", command]);
  expect(code, text).toBe(0);
  expect(scored(text)).toEqual(["code/tests/a.py", "more/b.py"]);
});

test("units with the same score keep the order of the paths, with each directory before a longer file name", () => {
  const files = { "a-b.py": unit, "a/b.py": unit, "a.py": unit };
  const { text } = crap({ ...files, [DATA]: report(Object.fromEntries(Object.keys(files).map((file) => [file, covered]))) });
  expect(Array.from(text.matchAll(/% (.*):1 a$/gm), ([, file]) => file)).toEqual(["a/b.py", "a-b.py", "a.py"]);
});

test("the report agrees with the sources when the project path is a symbolic link", () => {
  const root = makeRepo({});
  const link = join(root, "link");
  mkdirSync(join(root, "real"));
  symlinkSync(join(root, "real"), link);
  const text = report({ [join(link, "a.py")]: covered });
  const command = `printf 'def a():\\n    pass\\n' > a.py && echo '${text}' > ${DATA}`;
  expect(crap({}, ["--root", link, `--coverage-command=${command}`], root)).toMatchObject({
    code: 0, text: expect.stringContaining("coverage=100%"),
  });
});

test("a file with a different encoding is a source file", () => {
  const root = makeRepo({ [DATA]: report({ "a.py": [[2, 3], []] }) });
  const command = String.raw`--coverage-command=printf '# coding: latin-1\ndef a():\n    return "\351"\n' > a.py`;
  expect(crap({}, [command], root)).toMatchObject({ code: 0, text: expect.stringContaining("coverage=100% a.py:2 a") });
});

test.each<[string, Record<string, string>]>([
  ["there are no Python files", { [DATA]: report({ [SOURCE]: covered }) }],
  ["the Python files have no functions", { [SOURCE]: "a = 1\n", [DATA]: report({ [SOURCE]: covered }) }],
])("an empty report fails when %s", (_name, files) => {
  expect(crap(files)).toMatchObject({ code: 1, text: expect.stringContaining("the report is empty") });
});

const ok = { [SOURCE]: unit, [DATA]: report({ [SOURCE]: covered }) };
test.each<[string, Record<string, string>, string[], string]>([
  ["a failed coverage command", ok, ["--coverage-command", "false | cat"], "coverage command"],
  ["no coverage data", { [SOURCE]: unit }, [], "No data to report."],
  ["an empty coverage report", { ...ok, [DATA]: report({}) }, [], "agrees"],
  ["a report of a different project", { ...ok, [DATA]: report({ "../b.py": covered }) }, [], "agrees"],
  ["a report that is not JSON", { ...ok, [DATA]: "<coverage/>" }, [], "invalid coverage report"],
  ["a report with a different format", { ...ok, [DATA]: '{"files":{"src/sample.py":{}}}' }, [], "invalid coverage report"],
  ["a source file with a syntax error", { ...ok, "src/b.py": "def b(:\n" }, [], "src/b.py"],
  ["a source directory that does not exist", ok, ["--source", "src no"], "no directory no"],
  ["a threshold that is not a number", ok, ["--threshold", "six"], "threshold"],
  ["a threshold of 0", ok, ["--threshold", "0"], "threshold"],
  ["an infinite threshold", ok, ["--threshold", "inf"], "threshold"],
  ["an unknown option", ok, ["--limit", "6"], "--limit"],
])("the check cannot run with %s", (_name, files, args, message) => {
  const result = crap(files, args);
  expect(result.text).toContain(message);
  expect(result.code).toBe(2);
});

test("the check cannot run with a Radon version without a checksum", () => {
  const result = run("python3", [SCRIPT, "--coverage-command=true"], environment({ RADON_VERSION: "6.0.0" }), makeRepo(ok));
  expect(result).toMatchObject({ status: 2, output: expect.stringContaining("RADON_SHA256") });
});

test("an empty option selects the default", () => {
  const root = makeRepo({ ...ok, "bin/pytest": '#!/bin/sh\necho "$*" > calls.log\n' });
  const env = environment({ PATH: `${root}/bin:${process.env.PATH}` });
  const args = [SCRIPT, "--root=", "--threshold=", "--coverage-command=", "--coverage-file=", "--source="];
  expect(run("python3", args, env, root)).toMatchObject({
    status: 0, output: expect.stringContaining("crap: 1 unit(s), 0 with a score of 6 or more"),
  });
  expect(readFileSync(join(root, "calls.log"), "utf8")).toBe("--cov\n");
  for (const directory of ["scripts", "src/crap"]) expect(existsSync(join(repoRoot, directory, "__pycache__"))).toBe(false);
});

test("the threshold self-test checks both failing units", () => {
  const selftest = (executed: number[], missing: number[]) => {
    const root = makeRepo({ [SOURCE]: FOUR + TWO, [DATA]: report({ [SOURCE]: [executed, missing] }) });
    return runScript("selftest-crap-python.sh", [root, "--coverage-command=true"], environment());
  };
  expect(selftest([1, 2, 3, 4, 5, 6, 9], [10])).toMatchObject({ status: 0 });
  expect(selftest([1, 2, 3, 4, 5, 6, 9, 10], []).status).toBe(1);
});
