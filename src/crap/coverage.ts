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
  const totals = units.map(() => ({ all: 0, covered: 0 }));
  for (const [id, statement] of Object.entries(file.statementMap)) {
    const total = totals[units.findLastIndex((unit) => contains(unit.body, statement.start))];
    if (!total) continue;
    total.all += 1;
    if (wasCovered(file.s[id])) total.covered += 1;
  }
  return totals.map(({ all, covered }) => (all === 0 ? 0 : covered / all));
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
