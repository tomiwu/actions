export interface Position {
  line: number;
  column: number;
}

export interface Range {
  start: Position;
  end: Position;
}

export interface FileCoverage {
  statementMap: Record<string, Range>;
  s: Record<string, number>;
}

export function unitCoverage(units: readonly { body: Range }[], file: FileCoverage): number[] | undefined {
  const statements = Object.entries(file.statementMap);
  if (statements.length === 0) return undefined;
  const counts = units.map((): (number | undefined)[] => []);
  for (const [id, { start }] of statements) {
    checkPosition(start);
    // In source order, the last match is the innermost unit.
    const index = units.findLastIndex((unit) => contains(unit.body, start));
    counts[index]?.push(file.s[id]);
  }
  return counts.map(coveredRatio);
}

function checkPosition({ line, column }: Position) {
  if (!Number.isSafeInteger(line) || line < 1 || !Number.isSafeInteger(column) || column < 0) {
    throw new Error("invalid statement position in the coverage report");
  }
}

export function coveredRatio(counts: readonly (number | undefined)[]): number {
  return counts.length === 0 ? 0 : counts.filter(wasCovered).length / counts.length;
}

function wasCovered(count: number | undefined): boolean {
  if (count === undefined || !Number.isSafeInteger(count) || count < 0) {
    throw new Error("invalid statement count in the coverage report");
  }
  return count > 0;
}

function contains(range: Range, position: Position): boolean {
  return compare(range.start, position) <= 0 && compare(position, range.end) < 0;
}

function compare(a: Position, b: Position): number {
  return a.line - b.line || a.column - b.column;
}
