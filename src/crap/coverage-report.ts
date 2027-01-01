import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Unit } from "./complexity.ts";
import { unitCoverage, type FileCoverage } from "./coverage.ts";
import { lcovCoverage, parseLcov } from "./lcov.ts";

export type CoverageOf = (path: string, units: readonly Unit[]) => number[] | undefined;

const DEFAULT_REPORTS = ["coverage/coverage-final.json", "coverage/lcov.info"];

export function readCoverage(root: string, file?: string): CoverageOf {
  const candidates = (file ? [file] : DEFAULT_REPORTS).map((name) => resolve(root, name));
  const path = candidates.find(existsSync);
  if (!path) throw new Error(`the coverage report ${candidates.join(" or ")} is missing`);
  const text = readFileSync(path, "utf8").trimStart();
  if (text.startsWith("{")) {
    const files = JSON.parse(text) as Record<string, FileCoverage>;
    return indexCoverage(root, Object.entries(files), unitCoverage);
  }
  return indexCoverage(root, parseLcov(text), lcovCoverage);
}

function indexCoverage<T>(
  root: string,
  entries: Iterable<[string, T]>,
  measure: (units: readonly Unit[], file: T) => number[] | undefined,
): CoverageOf {
  const files = new Map<string, T>();
  for (const [name, file] of entries) {
    const path = resolve(root, name);
    if (files.has(path)) throw new Error(`duplicate coverage for ${name}`);
    files.set(path, file);
  }
  return (path, units) => {
    const file = files.get(path);
    return file === undefined ? undefined : measure(units, file);
  };
}
