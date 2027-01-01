import { mkdirSync, realpathSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { runCrap } from "../src/crap/cli.ts";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const fixture = (name: string) => join(repoRoot, "fixtures", "crap", name);

test("the check fails for a sample unit with score 6", () => {
  const result = runScript("check-crap.sh", [fixture("fail")]);
  expect(result.output).toMatch(/FAIL +6\.00 .*atLimit/);
  expect(result.output).toMatch(/ok +1\.00 .*covered/);
  expect(result.status).toBe(1);
});

test("the check passes for a sample unit below 6", () => {
  const result = runScript("check-crap.sh", [fixture("pass")]);
  expect(result.output).toMatch(/ok +2\.00 .*belowLimit/);
  expect(result.status).toBe(0);
});

test("a caller can set a stricter threshold", () => {
  const result = runScript("check-crap.sh", [fixture("pass")], { CRAP_THRESHOLD: "2" });
  expect(result.output).toMatch(/FAIL +2\.00 .*belowLimit/);
  expect(result.status).toBe(1);
});

test("an empty report fails when TypeScript files exist", () => {
  const result = runScript("check-crap.sh", [fixture("no-units")]);
  expect(result.output).toContain("the report is empty");
  expect(result.status).toBe(1);
});

test("the check passes and prints the fact when there are no TypeScript files", () => {
  const result = runScript("check-crap.sh", [fixture("no-typescript")]);
  expect(result.output).toContain("no TypeScript files");
  expect(result.status).toBe(0);
});

const source = "export function f() { return 1; }\n";

test("only source files are in the file list", () => {
  const root = makeRepo({
    "src/a.ts": source, "src/b.mts": source, "src/a.test.ts": source, "src/a.d.ts": "", "src/node_modules/x.ts": source, "other/c.ts": source,
  });
  expect(runCrap(["--root", root, "--list-files"])).toEqual({ code: 0, text: "src/a.ts\nsrc/b.mts" });
  expect(runCrap(["--root", root, "--source", "other", "--list-files"])).toEqual({ code: 0, text: "other/c.ts" });
});

test.each(["six", "0", "-1", "", "Infinity", "1e999"])("threshold %j is an error", (threshold) => {
  const root = makeRepo({ "src/a.ts": source });
  expect(runCrap(["--root", root, `--threshold=${threshold}`])).toMatchObject({ code: 2, text: expect.stringContaining("threshold") });
});

test("the check rejects a source list with only spaces", () => {
  const result = runScript("check-crap.sh", [fixture("fail")], { CRAP_SOURCES: "  " });
  expect(result.status).not.toBe(0);
  expect(result.output).toContain("CRAP_SOURCES");
});

test("an absolute coverage path selects an existing report only", () => {
  const root = project(1);
  const report = join(root, "coverage/coverage-final.json");
  const args = ["--root", root, "--coverage", report];
  expect(runCrap(args).code).toBe(0);
  expect(runCrap([...args, "--run-tests"])).toMatchObject({ code: 2, text: expect.stringContaining("--coverage") });
});

test("an absolute source directory selects the same units as a relative one", () => {
  const root = project(1);
  const check = (source: string) => runCrap(["--root", root, "--source", source]);
  expect(check(join(root, "src"))).toEqual(check("src"));
});

test.each(["src", "scripts"])("a missing coverage report is an error with only %s", (dir) => {
  const root = makeRepo({ [`${dir}/a.ts`]: source });
  expect(runCrap(["--root", root])).toMatchObject({ code: 2, text: expect.stringContaining("coverage-final.json") });
});

test("a file with units and without coverage data is an error", () => {
  const root = makeRepo({ "src/a.ts": source, "coverage/coverage-final.json": "{}" });
  expect(runCrap(["--root", root])).toMatchObject({ code: 2, text: expect.stringContaining("no coverage data for src/a.ts") });
});

// Makes a project with one branch unit (complexity 2) and a coverage report with the given statement count.
function project(count: number): string {
  const root = realpathSync(makeRepo({ "src/a.ts": "export const f = (a: number) => {\n  return a ? 1 : 2;\n};\n" }));
  const statement = { start: { line: 2, column: 2 }, end: { line: 2, column: 19 } };
  const report = { [join(root, "src/a.ts")]: { statementMap: { 0: statement }, s: { 0: count } } };
  mkdirSync(join(root, "coverage"));
  writeFileSync(join(root, "coverage/coverage-final.json"), JSON.stringify(report));
  return root;
}

test("the exit code follows the score of the units", () => {
  expect(runCrap(["--root", project(0)])).toMatchObject({ code: 1, text: expect.stringMatching(/FAIL +6\.00 .* f\n/) });
  expect(runCrap(["--root", project(1)])).toMatchObject({ code: 0, text: expect.stringMatching(/ok +2\.00 .* f\n/) });
});

test("a negative count cannot give full coverage", () => {
  expect(runCrap(["--root", project(-1)])).toMatchObject({ code: 2, text: expect.stringContaining("count") });
});

test("files without a unit give an empty report, and no files give a pass only on request", () => {
  const root = makeRepo({ "src/a.ts": "export const a = 1;\n", "coverage/coverage-final.json": "{}" });
  expect(runCrap(["--root", root])).toMatchObject({ code: 1, text: expect.stringContaining("the report is empty") });
  const noFiles = ["--root", root, "--source", "other"];
  expect(runCrap(noFiles)).toMatchObject({ code: 1, text: expect.stringContaining("no TypeScript files") });
  expect(runCrap([...noFiles, "--allow-no-files"])).toMatchObject({ code: 0, text: expect.stringContaining("no TypeScript files") });
});

test("an LCOV report can have relative and absolute paths", () => {
  const root = realpathSync(makeRepo({ "src/a.ts": source, "src/b.ts": source }));
  const section = (file: string) => `SF:${file}\nFN:1,f\nFNDA:1,f\nDA:1,1\nend_of_record\n`;
  const report = join(root, "lcov.info");
  writeFileSync(report, section("src/a.ts") + section(join(root, "src/b.ts")));
  expect(runCrap(["--root", root, "--coverage=lcov.info"])).toMatchObject({ code: 0, text: expect.stringContaining("2 unit(s), 0 with") });
  writeFileSync(report, section("src/a.ts"));
  expect(runCrap(["--root", root, "--coverage=lcov.info"])).toMatchObject({ code: 2, text: expect.stringContaining("no coverage data for src/b.ts") });
});

test("two paths to the same source file cannot replace its coverage", () => {
  const root = makeRepo({
    "src/a.ts": source,
    "coverage/lcov.info": "SF:src/a.ts\nDA:1,0\nend_of_record\nSF:./src/a.ts\nDA:1,1\nend_of_record\n",
  });
  expect(runCrap(["--root", root])).toMatchObject({ code: 2, text: expect.stringContaining("src/a.ts") });
});
