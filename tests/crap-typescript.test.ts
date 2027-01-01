import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { makeRepo, repoRoot, run } from "./helpers.ts";

// One unit with complexity 5 on lines 1 to 3. With full coverage its CRAP score is 5.
const SOURCE = "export function five(a: number, b: number) {\n  return a ? 1 : b ? 2 : a > b ? 3 : b > 9 ? 4 : 5;\n}\n";

/** Runs the script outside Actions, as a local gate does. */
function crap(root: string, ...args: string[]) {
  return run("node", [join(repoRoot, "scripts/crap-typescript.mts"), ...args], {}, root);
}

function project(name: string, report: (file: string) => string, source = SOURCE): string {
  const root = realpathSync(makeRepo({ "src/a.ts": source }));
  mkdirSync(join(root, "coverage"));
  writeFileSync(join(root, "coverage", name), report(join(root, "src/a.ts")));
  return root;
}

const statement = { start: { line: 2, column: 2 }, end: { line: 2, column: 50 } };
const json = (count: number) =>
  project("coverage-final.json", (file) => JSON.stringify({ [file]: { statementMap: { 0: statement }, s: { 0: count } } }));
const lcov = (count: number) =>
  project("lcov.info", () => `TN:\nSF:src/a.ts\nFN:1,five\nFNDA:${count},five\nDA:2,${count}\nend_of_record\n`);

test.each([["Istanbul JSON", json], ["LCOV", lcov]])("%s: a score below the threshold passes, other scores fail", (_name, make) => {
  const covered = make(1);
  const pass = crap(covered, "--threshold", "6");
  expect(pass.output).toMatch(/ok +5\.00 .*five/);
  expect(pass.status).toBe(0);

  const strict = crap(covered, "--threshold", "4");
  expect(strict.output).toMatch(/FAIL +5\.00 .*five/);
  expect(strict.status).toBe(1);

  const uncovered = crap(make(0), "--threshold", "6");
  expect(uncovered.output).toMatch(/FAIL +30\.00 .*five/);
  expect(uncovered.status).toBe(1);
});

test.each([
  ["no units", project.bind(null, "coverage-final.json", () => "{}", "export const a = 1;\n")],
  ["an empty JSON report", project.bind(null, "coverage-final.json", () => "{}")],
  ["an empty LCOV report", project.bind(null, "lcov.info", () => "")],
  ["no TypeScript files", () => makeRepo({ "lib/a.js": "" })],
  ["no report", () => makeRepo({ "src/a.ts": SOURCE })],
])("the check fails with %s", (_name, make) => {
  const result = crap(make(), "--threshold", "6");
  expect(result.output).toMatch(/^crap: /);
  expect(result.status).not.toBe(0);
});

test("a caller can set the report and a list of source directories", () => {
  const root = lcov(1);
  expect(crap(root, "--coverage=coverage/lcov.info", "--source=lib src").status).toBe(0);
  expect(crap(root, "--coverage=", "--source=src").status).toBe(0);
  expect(crap(root, "--coverage=other.info").output).toContain("other.info");
  expect(crap(root, "--source= ").output).toContain("--source");
});
