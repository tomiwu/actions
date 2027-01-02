import { spawnSync, type SpawnSyncOptionsWithStringEncoding } from "node:child_process";
import { existsSync, readdirSync, realpathSync, statSync } from "node:fs";
import { join, resolve, sep } from "node:path";
import { parseArgs } from "node:util";
import { ensureTool } from "../tools.ts";
import type { Result } from "./cli.ts";
import { collectCoverage, main } from "./lizard-check.ts";
import { crapScore, formatReport, type ScoredUnit } from "./report.ts";
import { parseThreshold } from "./threshold.ts";

interface PythonUnit {
  file: string;
  name: string;
  line: number;
  complexity: number;
  /** Body lines without the body lines of nested functions. */
  lines: number[];
}

type Lines = [executed: Set<number>, missing: Set<number>];

const UNITS_SCRIPT = join(import.meta.dirname, "python-units.py");
const IGNORED_DIRECTORY = /^\.|^(node_modules|__pycache__)$/;
// setup.py is a manifest. build and dist are output directories only in the project directory.
const NOT_MAIN = /^(build|dist)\/|(^|\/)tests?\/|(^|\/)(test_[^/]*|[^/]*_test|conftest|setup)\.py$/;

/** Runs the coverage command and calculates the scores from coverage.py and the complexity of Radon. */
export function runPythonCrap(args: string[]): Result {
  try {
    return check(args);
  } catch (error) {
    return { code: 2, text: `crap: ${(error as Error).message}` };
  }
}

function options(args: string[]) {
  const { values } = parseArgs({
    args,
    options: {
      root: { type: "string", default: "." },
      threshold: { type: "string", default: "" },
      "coverage-command": { type: "string", default: "" },
      "coverage-file": { type: "string", default: "" },
      source: { type: "string", multiple: true, default: [] },
    },
  });
  const dataFile = values["coverage-file"];
  return {
    threshold: parseThreshold(values.threshold || "6"),
    root: realpathSync(values.root || "."),
    command: values["coverage-command"] || "pytest --cov",
    sources: values.source.join(" ").split(/\s+/).filter(Boolean),
    env: dataFile ? { ...process.env, COVERAGE_FILE: dataFile } : process.env,
  };
}

function check(args: string[]): Result {
  const { threshold, root, command, sources, env } = options(args);
  collectCoverage(root, command, env);
  const files = findSources(root, sources);
  const units = files.length === 0 ? [] : findUnits(root, files);
  if (units.length === 0) return { code: 1, text: `crap: the report is empty, ${files.length} Python file(s)` };
  const { text, failed } = formatReport(scoreUnits(root, units, readCoverage(root, files, env)), threshold);
  return { code: failed > 0 ? 1 : 0, text };
}

/** Gives the paths relative to the root, or the absolute paths of files outside the root. */
function findSources(root: string, directories: readonly string[]): string[] {
  const inRoot = (path: string) => path.startsWith(root + sep) ? path.slice(root.length + 1) : path;
  const files = directories.length === 0
    ? pythonFiles(root).map(inRoot).filter((file) => !NOT_MAIN.test(file))
    : directories.flatMap((directory) => pythonFiles(sourceDirectory(root, directory)).map(inRoot));
  return sortByParts(files);
}

function sourceDirectory(root: string, directory: string): string {
  const path = resolve(root, directory);
  if (!statSync(path, { throwIfNoEntry: false })?.isDirectory()) throw new Error(`there is no directory ${directory}`);
  return path;
}

/** Hidden directories, packages and virtual environments do not contain source files of the project. */
function pythonFiles(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (!entry.isDirectory()) return entry.name.endsWith(".py") ? [path] : [];
    return IGNORED_DIRECTORY.test(entry.name) || existsSync(join(path, "pyvenv.cfg")) ? [] : pythonFiles(path);
  });
}

/** Sorts as Python sorts paths: a directory comes before a file with a longer name. */
function sortByParts(files: string[]): string[] {
  return [...new Set(files)].map((file) => file.replaceAll("/", "\0")).sort().map((file) => file.replaceAll("\0", "/"));
}

function findUnits(root: string, files: string[]): PythonUnit[] {
  const env = { ...process.env, PYTHONPATH: ensureTool("radon") };
  return JSON.parse(runPython(["-B", UNITS_SCRIPT], { cwd: root, env, input: JSON.stringify(files) })) as PythonUnit[];
}

/** Gives the executed lines and the missing lines of each file in the coverage data. */
function readCoverage(root: string, files: readonly string[], env: NodeJS.ProcessEnv): Map<string, Lines> {
  const args = ["-m", "coverage", "json", "--fail-under=0", "-q", "-o", "-"];
  const coverage = parseReport(root, runPython(args, { cwd: root, env }, "coverage.py cannot read the coverage data"));
  if (!files.some((file) => coverage.has(realPath(root, file)))) {
    throw new Error("no Python file agrees with a source file in the coverage report");
  }
  return coverage;
}

/** Runs the Python of the project. The entry script sets CRAP_PYTHON. */
function runPython(args: string[], options: Omit<SpawnSyncOptionsWithStringEncoding, "encoding">, failure = ""): string {
  const { error, status, stdout, stderr } = spawnSync(process.env.CRAP_PYTHON || "python3", args, {
    ...options, encoding: "utf8", maxBuffer: 2 ** 28,
  });
  if (error || status !== 0) throw new Error([failure, error?.message, stdout, stderr].filter(Boolean).join("\n").trim());
  return stdout;
}

function parseReport(root: string, text: string): Map<string, Lines> {
  try {
    const { files } = JSON.parse(text) as { files: Record<string, { executed_lines: unknown; missing_lines: unknown }> };
    return new Map(Object.entries(files).map(([file, data]) =>
      [realPath(root, file), [lineSet(data.executed_lines), lineSet(data.missing_lines)]]));
  } catch (error) {
    throw new Error(`invalid coverage report: ${(error as Error).message}`);
  }
}

function lineSet(lines: unknown): Set<number> {
  if (!Array.isArray(lines)) throw new TypeError("a file in the report has no list of lines");
  return new Set(lines as number[]);
}

function realPath(root: string, file: string): string {
  const path = resolve(root, file);
  return existsSync(path) ? realpathSync(path) : path;
}

function scoreUnits(root: string, units: readonly PythonUnit[], coverage: Map<string, Lines>): ScoredUnit[] {
  return units.map(({ file, name, line, complexity, lines }) => {
    const ratio = coveredRatio(lines, coverage.get(realPath(root, file)));
    return { file, name, line, complexity, coverage: ratio, score: crapScore(complexity, ratio) };
  });
}

function coveredRatio(lines: readonly number[], [executed, missing]: Lines = [new Set(), new Set()]): number {
  const covered = lines.filter((line) => executed.has(line)).length;
  return covered === 0 ? 0 : covered / (covered + lines.filter((line) => missing.has(line)).length);
}

if (import.meta.main) main(runPythonCrap);
