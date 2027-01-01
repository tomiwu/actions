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

type Add = (file: LcovFile, match: RegExpExecArray) => void;

const RECORDS = new Map<string, [RegExp, Add]>([
  ["DA", [/^DA:(\d+),(\d+)(?:,.*)?$/, addLine]],
  ["FN", [/^FN:(\d+),(?:\d+,)?(.+)$/, addFunction]],
  ["FNDA", [/^FNDA:(\d+),(.+)$/, setHits]],
]);

function numberField(record: RegExpExecArray, index: number, minimum: number) {
  const value = Number(record[index]);
  if (!Number.isSafeInteger(value) || value < minimum) throw new Error(`invalid LCOV record ${record[0]}`);
  return value;
}

function addLine(file: LcovFile, record: RegExpExecArray) {
  const line = numberField(record, 1, 1);
  if (file.lines.has(line)) throw new Error(`duplicate LCOV record ${record[0]}`);
  file.lines.set(line, numberField(record, 2, 0));
}

function addFunction(file: LcovFile, record: RegExpExecArray) {
  file.functions.push({ line: numberField(record, 1, 1), name: record[2]! });
}

// Match repeated function names in declaration order.
function setHits(file: LcovFile, record: RegExpExecArray) {
  const fn = file.functions.find((entry) => entry.name === record[2] && entry.hits === undefined);
  if (!fn) throw new Error(`there is no FN record for the LCOV record ${record[0]}`);
  fn.hits = numberField(record, 1, 0);
}

export function parseLcov(text: string): Map<string, LcovFile> {
  const files = new Map<string, LcovFile>();
  let current: LcovFile | undefined;
  for (const line of text.split(/\r?\n/)) {
    if (line === "end_of_record") current = undefined;
    else if (line.startsWith("SF:")) current = addFile(files, line.slice(3));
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
  const record = RECORDS.get(line.split(":", 1)[0]!);
  if (!record) return;
  const [pattern, add] = record;
  const match = pattern.exec(line);
  if (!file || !match) throw new Error(`invalid LCOV record ${line}`);
  add(file, match);
}

interface LcovUnit {
  line: number;
  body: Range;
}

export function lcovCoverage(units: readonly LcovUnit[], file: LcovFile): number[] | undefined {
  if (file.lines.size === 0) return undefined;
  const hits = functionHits(units, file.functions);
  return units.map((unit, index) => (hits[index] === 0 ? 0 : coveredRatio(unitLines(unit, units, file.lines))));
}

// The units and the FN records are in source order. An FN line is between the first line of its unit and the body.
function functionHits(units: readonly LcovUnit[], functions: readonly FunctionRecord[]) {
  const hits: (number | undefined)[] = [];
  for (const { line, hits: count } of functions) {
    const index = units.findIndex((unit, i) => !(i in hits) && unit.line <= line && line <= unit.body.start.line);
    if (index >= 0) hits[index] = count;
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
