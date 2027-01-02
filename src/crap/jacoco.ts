import { globSync, readFileSync } from "node:fs";
import { join } from "node:path";

interface Instructions {
  missed: number;
  covered: number;
}

/** Instructions of each line of a source file. */
export type Lines = Map<number, Instructions>;

interface Report {
  name: string;
  /** Directory of the Gradle module that made the report. It ends with a slash, or it is empty. */
  module: string;
  /** The key is the package directory and the file name, for example `org/sample/Main.kt`. */
  sources: Map<string, Lines>;
}

const DEFAULT_REPORTS = "**/build/reports/jacoco/**/*.xml";
const TAGS = /<(package|sourcefile|line) ([^>]*)>/g;

export function readReports(root: string, patterns: readonly string[]): Report[] {
  const names = (patterns.length > 0 ? patterns : [DEFAULT_REPORTS]).flatMap((pattern) => {
    const files = globSync(pattern, { cwd: root, exclude: ["**/node_modules/**"] });
    if (files.length === 0) throw new Error(`there is no JaCoCo XML report ${pattern}`);
    return files;
  });
  return [...new Set(names)].sort().map((name) => {
    const sources = parseReport(readFileSync(join(root, name), "utf8"));
    if (sources.size === 0) throw new Error(`there are no source files in the JaCoCo report ${name}`);
    return { name, module: /^(?:.*?\/)??(?=build\/)/.exec(name)?.[0] ?? "", sources };
  });
}

function parseReport(xml: string): Map<string, Lines> {
  const sources = new Map<string, Lines>();
  let directory = "";
  let lines: Lines = new Map();
  for (const [, tag, attributes] of xml.matchAll(TAGS)) {
    if (tag === "line") addLine(lines, attributes!);
    else if (tag === "package") directory = nameOf(attributes!);
    else sources.set(sourceKey(directory, nameOf(attributes!)), lines = new Map());
  }
  return sources;
}

function nameOf(attributes: string): string {
  return /\bname="([^"]*)"/.exec(attributes)?.[1] ?? "";
}

function addLine(lines: Lines, attributes: string) {
  const match = /^nr="(\d+)" mi="(\d+)" ci="(\d+)"/.exec(attributes);
  if (!match) throw new Error(`invalid line in the JaCoCo report: ${attributes}`);
  lines.set(Number(match[1]), { missed: Number(match[2]), covered: Number(match[3]) });
}

export function sourceKey(directory: string, file: string): string {
  return directory ? `${directory}/${file}` : file;
}

/** Gives the coverage of a source file. The result is undefined when no report contains the file. */
export function coverageFinder(reports: readonly Report[]) {
  const users = new Map<Lines, string>();
  return (file: string, key: string): Lines | undefined => {
    const found = nearest(reports.filter(({ sources }) => sources.has(key)), file);
    const parts = found.map(({ sources }) => sources.get(key)!);
    for (const [index, lines] of parts.entries()) {
      const user = users.get(lines);
      if (user) throw new Error(`${user} and ${file} have the same package and name in ${found[index]!.name}`);
      users.set(lines, file);
    }
    return parts.length === 0 ? undefined : merge(parts);
  };
}

// Modules can have files with the same package and name. Thus the report of the module of the file has priority.
function nearest(reports: readonly Report[], file: string): readonly Report[] {
  const near = reports.filter(({ module }) => file.startsWith(module));
  const depth = Math.max(...near.map(({ module }) => module.length));
  return near.length === 0 ? reports : near.filter(({ module }) => module.length === depth);
}

function merge(parts: readonly Lines[]): Lines {
  const merged: Lines = new Map();
  for (const [line, count] of parts.flatMap((lines) => [...lines])) {
    const other = merged.get(line);
    if (!other || other.covered < count.covered) merged.set(line, count);
  }
  return merged;
}

interface Span {
  line: number;
  end: number;
}

/** Gives the ratio of covered instructions in a unit. The lines of a nested unit do not belong to the outer unit. */
export function instructionCoverage(unit: Span, units: readonly Span[], lines: Lines): number {
  const nested = units.filter((other) => other !== unit && unit.line <= other.line && other.end <= unit.end);
  const all = [...lines].filter(([line]) => contains(unit, line));
  const own = all.filter(([line]) => !nested.some((other) => contains(other, line)));
  let missed = 0;
  let covered = 0;
  for (const [, count] of own.length > 0 ? own : all) {
    missed += count.missed;
    covered += count.covered;
  }
  return covered === 0 ? 0 : covered / (missed + covered);
}

function contains({ line, end }: Span, position: number): boolean {
  return line <= position && position <= end;
}
