import { spawnSync } from "node:child_process";
import { globSync, readFileSync, realpathSync } from "node:fs";
import { basename, join } from "node:path";
import { parseArgs } from "node:util";
import type { Result } from "./cli.ts";
import { coverageFinder, instructionCoverage, readReports, sourceKey, type Lines } from "./jacoco.ts";
import { findLizardUnits, type LizardUnit } from "./lizard.ts";
import { crapScore, formatReport, type ScoredUnit } from "./report.ts";
import { parseThreshold } from "./threshold.ts";

const COVERAGE_COMMAND = "./gradlew test jacocoTestReport";

// The groups are the module directory and the name of the source set.
const SOURCE_SET = /^(.*?\/)??src\/([^/]+)\/(?:kotlin|java)\//;
const NOT_MODULE = /(^|\/)(build|buildSrc|node_modules|\.[^/]+)\//;
const TEST_SET = /^test|Test$/;

export function runKotlinCrap(args: string[]): Result {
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
      threshold: { type: "string" },
      "coverage-command": { type: "string" },
      report: { type: "string", multiple: true, default: [] },
      source: { type: "string", multiple: true, default: [] },
    },
  });
  return {
    root: realpathSync(values.root),
    threshold: parseThreshold(values.threshold || "6"),
    command: values["coverage-command"] || COVERAGE_COMMAND,
    reports: words(values.report),
    sources: words(values.source),
  };
}

function words(lists: string[]): string[] {
  return lists.flatMap((list) => list.split(/\s+/)).filter(Boolean);
}

function check(args: string[]): Result {
  const { root, threshold, command, reports, sources } = options(args);
  collectCoverage(root, command);
  const coverage = readReports(root, reports);
  const files = findSources(root, sources);
  const units = files.length === 0 ? [] : findLizardUnits(root, files);
  if (units.length === 0) return { code: 1, text: `crap: the report is empty, ${files.length} Kotlin file(s)` };
  const { text, failed } = formatReport(scoreUnits(units, findCoverage(root, files, coverage)), threshold);
  return { code: failed > 0 ? 1 : 0, text };
}

function collectCoverage(root: string, command: string) {
  const { status, error } = spawnSync("bash", ["-eo", "pipefail", "-c", command], { cwd: root, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) throw new Error(`the coverage command failed with the exit code ${status}`);
}

function findSources(root: string, directories: readonly string[]): string[] {
  const find = (pattern: string) => globSync(pattern, { cwd: root, exclude: ["**/node_modules/**"] });
  const files = directories.length > 0
    ? directories.flatMap((directory) => find(join(directory, "**/*.kt")))
    : find("**/src/*/{kotlin,java}/**/*.kt").filter(isMainCode);
  return [...new Set(files)].sort();
}

function isMainCode(file: string): boolean {
  const [, module = "", set = ""] = SOURCE_SET.exec(file) ?? [];
  return !NOT_MODULE.test(module) && !TEST_SET.test(set);
}

function findCoverage(root: string, files: readonly string[], reports: ReturnType<typeof readReports>): Map<string, Lines> {
  const find = coverageFinder(reports);
  const coverage = new Map<string, Lines>();
  for (const file of files) {
    const lines = find(file, sourceKey(packageDirectory(readFileSync(join(root, file), "utf8")), basename(file)));
    if (lines) coverage.set(file, lines);
  }
  if (coverage.size === 0) throw new Error("no Kotlin file agrees with a source file in the JaCoCo report");
  return coverage;
}

// A Kotlin file can be in a directory that is different from its package. JaCoCo shows only the package.
function packageDirectory(text: string): string {
  const code = text.replace(/\/\*[\s\S]*?\*\/|\/\/.*/g, " ");
  const name = /^[ \t]*package[ \t]+([^\s;]+)/m.exec(code)?.[1] ?? "";
  return name.replaceAll("`", "").replaceAll(".", "/");
}

function scoreUnits(units: readonly LizardUnit[], coverage: Map<string, Lines>): ScoredUnit[] {
  const byFile = Map.groupBy(units, ({ file }) => file);
  return units.map((unit) => {
    const { file, name, line, complexity } = unit;
    const ratio = instructionCoverage(unit, byFile.get(file)!, coverage.get(file) ?? new Map());
    return { file, name: name || "<anonymous>", line, complexity, coverage: ratio, score: crapScore(complexity, ratio) };
  });
}

if (import.meta.main) {
  const result = runKotlinCrap(process.argv.slice(2));
  console.log(result.text);
  process.exitCode = result.code;
}
