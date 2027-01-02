import { spawnSync } from "node:child_process";
import { globSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Result } from "./cli.ts";
import { unitCoverage, type Lines } from "./line-counts.ts";
import { findLizardUnits, type LizardUnit } from "./lizard.ts";
import { crapScore, formatReport, type ScoredUnit } from "./report.ts";
import { parseThreshold } from "./threshold.ts";

/** The parts of the check that are different for each language. */
export interface Language {
  name: string;
  /** Default command that runs the tests and writes the coverage reports. */
  coverageCommand: string;
  /** Extension of the source files, without the dot. */
  extension: string;
  /** Pattern of the files that can be default sources. */
  sources: string;
  /** Shows if a file that agrees with the pattern is a default source. */
  isMainCode: (file: string) => boolean;
  /** Gives the lines of each source file that is in a report. No patterns = the default reports. */
  readCoverage: (root: string, files: readonly string[], patterns: readonly string[]) => Map<string, Lines>;
}

/** Runs the coverage command and calculates the scores from the coverage and the complexity of Lizard. */
export function runLizardCrap(language: Language, args: string[]): Result {
  try {
    return check(language, args);
  } catch (error) {
    return { code: 2, text: `crap: ${(error as Error).message}` };
  }
}

/** Runs the check as a command. */
export function main(run: (args: string[]) => Result) {
  const result = run(process.argv.slice(2));
  console.log(result.text);
  process.exitCode = result.code;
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
    command: values["coverage-command"],
    reports: words(values.report),
    sources: words(values.source),
  };
}

function words(lists: string[]): string[] {
  return lists.flatMap((list) => list.split(/\s+/)).filter(Boolean);
}

function check(language: Language, args: string[]): Result {
  const { root, threshold, command, reports, sources } = options(args);
  collectCoverage(root, command || language.coverageCommand);
  const files = findSources(root, sources, language);
  const units = files.length === 0 ? [] : findLizardUnits(root, files);
  if (units.length === 0) return { code: 1, text: `crap: the report is empty, ${files.length} ${language.name} file(s)` };
  const { text, failed } = formatReport(scoreUnits(units, language.readCoverage(root, files, reports)), threshold);
  return { code: failed > 0 ? 1 : 0, text };
}

export function collectCoverage(root: string, command: string, env = process.env) {
  const { status, error } = spawnSync("bash", ["-eo", "pipefail", "-c", command], { cwd: root, env, stdio: "inherit" });
  if (error) throw error;
  if (status !== 0) throw new Error(`the coverage command failed with the exit code ${status}`);
}

function findSources(root: string, directories: readonly string[], { extension, sources, isMainCode }: Language): string[] {
  const find = (pattern: string) => globSync(pattern, { cwd: root, exclude: ["**/node_modules/**", "**/.build/**"] });
  const files = directories.length > 0
    ? directories.flatMap((directory) => find(join(directory, `**/*.${extension}`)))
    : find(sources).filter(isMainCode);
  return [...new Set(files)].sort();
}

function scoreUnits(units: readonly LizardUnit[], coverage: Map<string, Lines>): ScoredUnit[] {
  const byFile = Map.groupBy(units, ({ file }) => file);
  return units.map((unit) => {
    const { file, name, line, complexity } = unit;
    const ratio = unitCoverage(unit, byFile.get(file)!, coverage.get(file) ?? new Map());
    return { file, name: name || "<anonymous>", line, complexity, coverage: ratio, score: crapScore(complexity, ratio) };
  });
}
