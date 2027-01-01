import { expect, test } from "vitest";
import { unitCoverage } from "../src/crap/coverage.ts";
import { crapScore, formatReport, type ScoredUnit } from "../src/crap/report.ts";

test.each([
  [1, 1, 1],
  [2, 0, 6],
  [5, 1, 5],
  [6, 1, 6],
  [4, 0.5, 6],
])("complexity %d and coverage %d give CRAP %d", (complexity, coverage, score) => {
  expect(crapScore(complexity, coverage)).toBeCloseTo(score, 10);
});

const unit = (name: string, score: number): ScoredUnit => ({
  file: "src/a.ts", name, line: 1, complexity: 1, coverage: 1, score,
});

test("a score equal to the threshold fails and a score below it passes", () => {
  const report = formatReport([unit("below", 5.99), unit("equal", 6)], 6);
  expect(report.failed).toBe(1);
  expect(report.text).toMatch(/FAIL .*equal/);
  expect(report.text).toMatch(/ok .*below/);
});

test.each([{ line: 0, column: 0 }, { line: 1, column: -1 }, { line: 1.5, column: 0 }])(
  "an invalid statement position %j cannot silently remove a statement",
  (start) => {
    const body = { start: { line: 1, column: 0 }, end: { line: 3, column: 0 } };
    const statementMap = { 0: { start, end: body.end } };
    expect(() => unitCoverage([{ body }], { statementMap, s: { 0: 0 } })).toThrow("position");
  },
);

test("a statement belongs to the innermost unit that contains it", () => {
  const range = (a: number, b: number) => ({ start: { line: a, column: 0 }, end: { line: b, column: 0 } });
  const outer = { body: range(1, 10) };
  const inner = { body: range(3, 5) };
  const empty = { body: range(20, 21) };
  const coverage = {
    statementMap: { 0: range(2, 2), 1: range(4, 4), 2: range(6, 6), 3: range(15, 15) },
    s: { 0: 1, 1: 0, 2: 0, 3: 7 },
  };
  expect(unitCoverage([outer, inner, empty], coverage)).toEqual([0.5, 0, 0]);
});
