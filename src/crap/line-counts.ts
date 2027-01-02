/** What the coverage tool counts, for example instructions or regions. */
interface Count {
  missed: number;
  covered: number;
}

/** Counts of each line of a source file. */
export type Lines = Map<number, Count>;

/** When there is more than one report, the best result of each line counts. */
export function mergeLines(parts: readonly Lines[]): Lines {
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

/** Gives the ratio of covered counts in a unit. The lines of a nested unit do not belong to the outer unit. */
export function unitCoverage(unit: Span, units: readonly Span[], lines: Lines): number {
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
