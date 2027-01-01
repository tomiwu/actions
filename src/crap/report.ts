export interface ScoredUnit {
  file: string;
  name: string;
  line: number;
  complexity: number;
  coverage: number;
  score: number;
}

export function crapScore(complexity: number, coverage: number): number {
  return complexity ** 2 * (1 - coverage) ** 3 + complexity;
}

function formatUnit(unit: ScoredUnit, fails: boolean): string {
  const state = fails ? "FAIL" : "ok  ";
  const score = unit.score.toFixed(2).padStart(7);
  const coverage = `${(unit.coverage * 100).toFixed(0)}%`;
  return `${state} ${score} complexity=${unit.complexity} coverage=${coverage} ${unit.file}:${unit.line} ${unit.name}`;
}

export function formatReport(units: readonly ScoredUnit[], threshold: number): { text: string; failed: number } {
  let failed = 0;
  const lines = [];
  for (const unit of units.toSorted((a, b) => b.score - a.score)) {
    const fails = unit.score >= threshold;
    if (fails) failed++;
    lines.push(formatUnit(unit, fails));
  }
  lines.push(`crap: ${units.length} unit(s), ${failed} with a score of ${threshold} or more`);
  return { text: lines.join("\n"), failed };
}
