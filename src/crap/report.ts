// CRAP score and the text report.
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

/** Makes one line for each unit, with the highest score first. A score equal to the threshold fails. */
export function formatReport(units: readonly ScoredUnit[], threshold: number): { text: string; failed: number } {
  const failed = units.filter((unit) => unit.score >= threshold).length;
  const lines = units
    .toSorted((a, b) => b.score - a.score)
    .map((unit) => {
      const state = unit.score >= threshold ? "FAIL" : "ok  ";
      const score = unit.score.toFixed(2).padStart(7);
      const coverage = `${(unit.coverage * 100).toFixed(0)}%`;
      return `${state} ${score} complexity=${unit.complexity} coverage=${coverage} ${unit.file}:${unit.line} ${unit.name}`;
    });
  lines.push(`crap: ${units.length} unit(s), ${failed} with a score of ${threshold} or more`);
  return { text: lines.join("\n"), failed };
}
