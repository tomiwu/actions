import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import type { Unit } from "./complexity.ts";
import { unitCoverage, type FileCoverage } from "./coverage.ts";
import { lcovCoverage, parseLcov } from "./lcov.ts";

/** Gives the coverage of each unit of a file, or `undefined` when the report does not contain the file. */
export type CoverageOf = (path: string, units: readonly Unit[]) => number[] | undefined;

// The default paths of vitest, Jest and nyc.
const DEFAULT_REPORTS = ["coverage/coverage-final.json", "coverage/lcov.info"];

export function readCoverage(root: string, file?: string): CoverageOf {
  const candidates = (file ? [file] : DEFAULT_REPORTS).map((name) => resolve(root, name));
  const path = candidates.find((candidate) => existsSync(candidate));
  if (!path) throw new Error(`the coverage report ${candidates.join(" or ")} is missing`);
  const text = readFileSync(path, "utf8");
  return text.trimStart().startsWith("{") ? fromJson(text) : fromLcov(text, root);
}

function fromJson(text: string): CoverageOf {
  const files = JSON.parse(text) as Record<string, FileCoverage>;
  return (path, units) => files[path] && unitCoverage(units, files[path]);
}

// The paths in an LCOV report can be relative to the project directory.
function fromLcov(text: string, root: string): CoverageOf {
  const files = new Map([...parseLcov(text)].map(([path, file]) => [resolve(root, path), file]));
  return (path, units) => {
    const file = files.get(path);
    return file && lcovCoverage(units, file);
  };
}
