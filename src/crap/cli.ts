// The CRAP check: finds the TypeScript units, reads their coverage and compares each score with the threshold.
import { existsSync, globSync, readFileSync, realpathSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { findUnits, withParser, type Unit } from "./complexity.ts";
import { unitCoverage, type FileCoverage } from "./coverage.ts";
import { crapScore, formatReport, type ScoredUnit } from "./report.ts";

/** Exit code 0: pass. 1: a unit fails or the report is empty. 2: the check cannot run. */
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

function check(args: string[]): Result {
  const { values } = parseArgs({
    args,
    options: {
      root: { type: "string", default: "." },
      source: { type: "string", multiple: true, default: ["src", "scripts"] },
      threshold: { type: "string", default: "6" },
      coverage: { type: "string", default: "coverage/coverage-final.json" },
      "list-files": { type: "boolean", default: false },
    },
  });
  const root = realpathSync(values.root);
  const threshold = parseThreshold(values.threshold);
  const files = findFiles(root, values.source);
  if (values["list-files"]) return { code: 0, text: files.join("\n") };
  if (files.length === 0) return { code: 0, text: `crap: no TypeScript files in ${values.source.join(", ")}` };
  return evaluate(scoreFiles(root, files, join(root, values.coverage)), threshold);
}

function parseThreshold(text: string): number {
  const threshold = Number(text);
  if (!(threshold > 0)) throw new Error(`the threshold must be a number above 0, not "${text}"`);
  return threshold;
}

function findFiles(root: string, sources: string[]): string[] {
  const patterns = sources.map((source) => `${source}/**/*.{ts,mts,cts,tsx}`);
  return globSync(patterns, { cwd: root })
    .filter((file) => !NOT_SOURCE.test(file))
    .sort();
}

function evaluate(units: ScoredUnit[], threshold: number): Result {
  if (units.length === 0) return { code: 1, text: "crap: TypeScript files exist, but the report is empty" };
  const { text, failed } = formatReport(units, threshold);
  return { code: failed > 0 ? 1 : 0, text };
}

function scoreFiles(root: string, files: string[], coveragePath: string): ScoredUnit[] {
  if (!existsSync(coveragePath)) throw new Error(`the coverage report ${coveragePath} is missing`);
  const coverage = JSON.parse(readFileSync(coveragePath, "utf8")) as Record<string, FileCoverage>;
  return withParser((parse) =>
    files.flatMap((file) => {
      const path = join(root, file);
      const units = findUnits(parse(path, readFileSync(path, "utf8")));
      return units.length === 0 ? [] : scoreUnits(file, units, coverage[path]);
    }),
  );
}

function scoreUnits(file: string, units: Unit[], coverage: FileCoverage | undefined): ScoredUnit[] {
  if (!coverage) throw new Error(`there is no coverage data for ${file}`);
  const ratios = unitCoverage(units, coverage);
  return units.map(({ name, line, complexity }, index) => {
    const ratio = ratios[index]!;
    return { file, name, line, complexity, coverage: ratio, score: crapScore(complexity, ratio) };
  });
}
