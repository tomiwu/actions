import { spawnSync } from "node:child_process";
import { existsSync, globSync, readFileSync, realpathSync } from "node:fs";
import { join, relative } from "node:path";
import { mergeLines, type Lines } from "./line-counts.ts";

// SwiftPM keeps this link to the newest debug build. The name of the report is the name of the package.
const DEFAULT_REPORTS = ".build/debug/codecov/*.json";

/** Line, column, count, has a count, is the entry of a region, is a gap. */
type Segment = [number, number, number, boolean, boolean, boolean?];

interface LlvmReport {
  type: string;
  data: { files: { filename: string; segments: Segment[] }[] }[];
}

interface XcodeLine {
  line: number;
  isExecutable: boolean;
  executionCount?: number;
}

/** Format of `xccov view --archive --json`. The key is the path of the source file. */
type XcodeReport = Record<string, XcodeLine[]>;

/** Gives the counts of each source file. The keys are the paths relative to the root. */
export function readSwiftReports(root: string, patterns: readonly string[]): Map<string, Lines> {
  const files = findReports(root, patterns).flatMap((report) => readReport(root, report));
  const groups = Map.groupBy(files, ([path]) => relative(root, existsSync(path) ? realpathSync(path) : path));
  return new Map(Array.from(groups, ([file, parts]) => [file, mergeLines(parts.map(([, lines]) => lines))]));
}

function findReports(root: string, patterns: readonly string[]): string[] {
  const names = (patterns.length > 0 ? patterns : [DEFAULT_REPORTS]).flatMap((pattern) => {
    const found = globSync(pattern, { cwd: root });
    if (found.length === 0) throw new Error(`there is no coverage report ${pattern}`);
    return found;
  });
  return [...new Set(names)].sort();
}

function readReport(root: string, name: string): [string, Lines][] {
  const text = name.endsWith(".xcresult") ? exportResultBundle(root, name) : readFileSync(join(root, name), "utf8");
  const files = parseReport(name, text);
  if (files.length === 0) throw new Error(`there are no source files in the coverage report ${name}`);
  return files;
}

function exportResultBundle(root: string, name: string): string {
  const args = ["xccov", "view", "--archive", "--json", name];
  const { error, status, stdout, stderr } = spawnSync("xcrun", args, { cwd: root, encoding: "utf8", maxBuffer: 2 ** 29 });
  if (error) throw error;
  if (status !== 0) throw new Error(`xccov cannot read ${name}, exit code ${status}\n${stderr}`);
  return stdout;
}

function parseReport(name: string, text: string): [string, Lines][] {
  try {
    const report = JSON.parse(text) as LlvmReport | XcodeReport;
    return isLlvm(report) ? llvmFiles(report) : xcodeFiles(report);
  } catch (error) {
    throw new Error(`invalid coverage report ${name}: ${(error as Error).message}`);
  }
}

function isLlvm(report: LlvmReport | XcodeReport): report is LlvmReport {
  return report.type === "llvm.coverage.json.export";
}

// A region is a part of the code without a branch. Thus a line with a ternary operator has more than one region.
// A segment starts a region under the same conditions as in llvm-cov. A skipped region has no count.
function llvmFiles({ data }: LlvmReport): [string, Lines][] {
  return data.flatMap(({ files }) => files).map(({ filename, segments }) => {
    const entries = segments.filter(([, , , hasCount, isEntry, isGap]) => hasCount && isEntry && !isGap);
    return [filename, countLines(entries.map(([line, , count]) => [line, count]))];
  });
}

function xcodeFiles(report: XcodeReport): [string, Lines][] {
  return Object.entries(report).map(([file, lines]) => {
    const executable = lines.filter(isExecutableLine);
    return [file, countLines(executable.map(({ line, executionCount }) => [line, executionCount]))];
  });
}

function isExecutableLine({ isExecutable }: XcodeLine): boolean {
  if (typeof isExecutable !== "boolean") throw new Error("the format is not from llvm-cov or xccov");
  return isExecutable;
}

function countLines(items: [number, number | undefined][]): Lines {
  const lines: Lines = new Map();
  for (const [line, count] of items) {
    const isCovered = hasRun(line, count);
    const { missed, covered } = lines.get(line) ?? { missed: 0, covered: 0 };
    lines.set(line, { missed: missed + Number(!isCovered), covered: covered + Number(isCovered) });
  }
  return lines;
}

function hasRun(line: number, count: number | undefined): boolean {
  if (!Number.isInteger(line) || !Number.isFinite(count)) throw new Error("a line has no count");
  return count !== 0;
}
