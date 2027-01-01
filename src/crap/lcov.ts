// Line coverage of each unit, from an LCOV report.
import { coveredRatio, type Range } from "./coverage.ts";

interface FunctionRecord {
  name: string;
  line: number;
  hits?: number;
}

export interface LcovFile {
  lines: Map<number, number>;
  functions: FunctionRecord[];
}

type Add = (file: LcovFile, number: number, text: string) => void;

// Each record has a pattern with a number and a text. All other record types are not necessary for the score.
const RECORDS: Record<string, [RegExp, Add]> = {
  DA: [/^DA:(\d+),(\d+)(?:,.*)?$/, (file, line, hits) => file.lines.set(line, Number(hits))],
  FN: [/^FN:(\d+),(?:\d+,)?(.+)$/, (file, line, name) => file.functions.push({ name, line })],
  FNDA: [/^FNDA:(\d+),(.+)$/, setHits],
};

// The FN records and the FNDA records have the same order. Thus two functions can have the same name.
function setHits(file: LcovFile, hits: number, name: string) {
  const record = file.functions.find((entry) => entry.name === name && entry.hits === undefined);
  if (!record) throw new Error(`there is no FN record for the LCOV record FNDA:${hits},${name}`);
  record.hits = hits;
}

export function parseLcov(text: string): Map<string, LcovFile> {
  const files = new Map<string, LcovFile>();
  let current: LcovFile | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("SF:")) current = addFile(files, line.slice(3));
    else addRecord(current, line);
  }
  return files;
}

function addFile(files: Map<string, LcovFile>, path: string): LcovFile {
  if (files.has(path)) throw new Error(`the LCOV report has more than one section for ${path}`);
  const file: LcovFile = { lines: new Map(), functions: [] };
  files.set(path, file);
  return file;
}

function addRecord(file: LcovFile | undefined, line: string) {
  const [type] = line.split(":", 1);
  if (!Object.hasOwn(RECORDS, type!)) return;
  const [pattern, add] = RECORDS[type!]!;
  const match = pattern.exec(line);
  if (!file || !match) throw new Error(`invalid LCOV record ${line}`);
  add(file, Number(match[1]), match[2]!);
}

interface LcovUnit {
  line: number;
  body: Range;
}

export function lcovCoverage(units: readonly LcovUnit[], file: LcovFile): number[] {
  const hits = functionHits(units, file.functions);
  return units.map((unit, index) => (hits[index] === 0 ? 0 : coveredRatio(unitLines(unit, units, file.lines))));
}

// The units and the FN records are in source order. An FN line is between the first line of its unit and the body.
function functionHits(units: readonly LcovUnit[], functions: readonly FunctionRecord[]) {
  const hits: (number | undefined)[] = [];
  const found = new Set<number>();
  for (const { line, hits: count } of functions) {
    const index = units.findIndex((unit, i) => !found.has(i) && unit.line <= line && line <= unit.body.start.line);
    if (index < 0) continue;
    found.add(index);
    hits[index] = count;
  }
  return hits;
}

// LCOV has no columns. Thus the first and the last line of a nested unit belong to the outer unit also.
function unitLines(unit: LcovUnit, units: readonly LcovUnit[], lines: Map<number, number>): number[] {
  const nested = units.filter((other) => other !== unit && isNested(other.body, unit.body));
  const isOwn = (line: number) => {
    const inUnit = unit.body.start.line <= line && line <= unit.body.end.line;
    return inUnit && !nested.some(({ body }) => body.start.line < line && line < body.end.line);
  };
  return [...lines].filter(([line]) => isOwn(line)).map(([, count]) => count);
}

function isNested(inner: Range, outer: Range): boolean {
  return outer.start.line <= inner.start.line && inner.end.line <= outer.end.line;
}
