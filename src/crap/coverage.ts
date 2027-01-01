// Statement coverage of each unit, from the Istanbul JSON report.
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

// In source order, the last match is the innermost unit.
export function unitCoverage(units: readonly { body: Range }[], file: FileCoverage): number[] {
  const counts = units.map((): (number | undefined)[] => []);
  for (const [id, statement] of Object.entries(file.statementMap)) {
    counts[units.findLastIndex((unit) => contains(unit.body, statement.start))]?.push(file.s[id]);
  }
  return counts.map(coveredRatio);
}

/** The ratio of the counts above 0. A unit without a count has no coverage. */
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
