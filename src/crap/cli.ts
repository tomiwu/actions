import { execFileSync } from "node:child_process";
import { globSync, readFileSync, realpathSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";
import { findUnits, withParser, type Unit } from "./complexity.ts";
import { readCoverage, type CoverageOf } from "./coverage-report.ts";
import { crapScore, formatReport, type ScoredUnit } from "./report.ts";

export interface Result {
  code: 0 | 1 | 2;
  text: string;
}

const NOT_SOURCE = /(^|\/)node_modules\/|\.d\.[cm]?ts$|\.(test|spec)\.[cm]?tsx?$/;

export function runCrap(args: string[]): Result {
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
      source: { type: "string", multiple: true },
      threshold: { type: "string", default: "6" },
      coverage: { type: "string" },
      "allow-no-files": { type: "boolean", default: false },
      "list-files": { type: "boolean", default: false },
      "run-tests": { type: "boolean", default: false },
    },
  });
  const defaults = values["run-tests"] ? process.env.CRAP_SOURCES : undefined;
  const sources = (values.source ?? [defaults || "src scripts"]).flatMap((list) => list.trim().split(/\s+/));
  if (sources.includes("")) throw new Error("CRAP_SOURCES or --source must specify a directory");
  return { ...values, root: realpathSync(values.root), sources };
}

function check(args: string[]): Result {
  const values = options(args);
  const { root, sources } = values;
  const threshold = parseThreshold(values.threshold);
  const patterns = sources.map((source) => {
    const directory = relative(root, resolve(root, source)) || ".";
    return `${directory}/**/*.{ts,mts,cts,tsx}`;
  });
  const files = globSync(patterns, { cwd: root }).filter((file) => !NOT_SOURCE.test(file)).sort();
  if (values["list-files"]) return { code: 0, text: files.join("\n") };
  if (files.length === 0) {
    return { code: values["allow-no-files"] ? 0 : 1, text: `crap: no TypeScript files in ${sources.join(", ")}` };
  }
  if (values["run-tests"]) collectCoverage(values, patterns);
  return evaluate(scoreFiles(root, files, readCoverage(root, values.coverage)), threshold);
}

function parseThreshold(text: string): number {
  const threshold = Number(text);
  if (!Number.isFinite(threshold) || threshold <= 0) {
    throw new Error(`the threshold must be a finite number above 0, not "${text}"`);
  }
  return threshold;
}

function collectCoverage({ root, coverage }: ReturnType<typeof options>, patterns: string[]) {
  if (coverage !== undefined) throw new Error("do not use --coverage with --run-tests");
  const vitest = resolve(import.meta.dirname, "../../node_modules/.bin/vitest");
  execFileSync(vitest, [
    "run", "--root", root, "--coverage.enabled", "--coverage.clean",
    "--coverage.provider=istanbul", "--coverage.reporter=json",
    `--coverage.reportsDirectory=${join(root, "coverage")}`,
    ...patterns.map((pattern) => `--coverage.include=${pattern}`),
  ], { stdio: "inherit" });
}

function evaluate(units: ScoredUnit[], threshold: number): Result {
  if (units.length === 0) return { code: 1, text: "crap: TypeScript files exist, but the report is empty" };
  const { text, failed } = formatReport(units, threshold);
  return { code: failed > 0 ? 1 : 0, text };
}

function scoreFiles(root: string, files: string[], coverageOf: CoverageOf): ScoredUnit[] {
  return withParser((parse) =>
    files.flatMap((file) => {
      const path = join(root, file);
      const units = findUnits(parse(path, readFileSync(path, "utf8")));
      return units.length === 0 ? [] : scoreUnits(file, units, coverageOf(path, units));
    }),
  );
}

function scoreUnits(file: string, units: Unit[], ratios: number[] | undefined): ScoredUnit[] {
  if (!ratios) {
    throw new Error(`there is no coverage data for ${file}. Include all source files in the coverage report.`);
  }
  return units.map(({ name, line, complexity }, index) => {
    const ratio = ratios[index]!;
    return { file, name, line, complexity, coverage: ratio, score: crapScore(complexity, ratio) };
  });
}
