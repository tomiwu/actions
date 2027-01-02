import { existsSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { runKotlinCrap } from "../src/crap/kotlin.ts";
import { findLizardUnits } from "../src/crap/lizard.ts";
import { makeRepo, runScript } from "./helpers.ts";

beforeEach(() => {
  for (const name of ["LIZARD_VERSION", "LIZARD_SHA256", "PYGMENTS_VERSION", "PYGMENTS_SHA256"]) vi.stubEnv(name, undefined);
  return () => vi.unstubAllEnvs();
});

const SOURCE = "src/main/kotlin/sample/A.kt";
const REPORT = "build/reports/jacoco/test/jacocoTestReport.xml";

// The line, the missed instructions and the covered instructions.
type Line = [number, number, number];

function report(files: Record<string, Line[]>) {
  const packages = Object.entries(files).map(([path, lines]) => {
    const [, name, file] = /^(?:(.*)\/)?([^/]+)$/.exec(path)!;
    const records = lines.map(([nr, mi, ci]) => `<line nr="${nr}" mi="${mi}" ci="${ci}" mb="0" cb="0"/>`);
    return `<package name="${name ?? ""}"><class name="x"><method name="&lt;init&gt;" desc="()V" line="1"/></class>`
      + `<sourcefile name="${file}">${records.join("")}</sourcefile></package>`;
  });
  return `<?xml version="1.0"?><report name="sample">${packages.join("")}</report>`;
}

/** Runs the check on existing reports. Thus the tests need no JDK and no Gradle. */
function crap(files: Record<string, string>, args: string[] = []) {
  return runKotlinCrap(["--root", makeRepo(files), "--coverage-command", "true", ...args]);
}

function single(source: string, lines: Line[], args: string[] = []) {
  return crap({ [SOURCE]: `package sample\n${source}`, [REPORT]: report({ "sample/A.kt": lines }) }, args);
}

const FOUR = `fun four(x: Int) = when {
  x < 1 -> 1
  x < 2 -> 2
  x < 3 -> 3
  else -> 4
}
`;
const FOUR_LINES: Line[] = [[2, 0, 2], [3, 0, 4], [4, 0, 4], [5, 0, 4], [6, 0, 1]];
const TWO = "fun two(x: Int) = if (x < 0) 1 else 2\n";

test.each([
  ["a unit with the score 4 and the default limit", [0, 9], [], 0, "crap: 2 unit(s), 0 with a score of 6 or more"],
  ["a unit with the score 6 and the default limit", [9, 0], [], 1, "crap: 2 unit(s), 1 with a score of 6 or more"],
  ["a limit above the score", [9, 0], ["--threshold", "6.01"], 0, "crap: 2 unit(s), 0 with a score of 6.01 or more"],
  ["a limit equal to the score", [0, 9], ["--threshold", "4"], 1, "crap: 2 unit(s), 1 with a score of 4 or more"],
  ["a limit just above the score", [0, 9], ["--threshold", "4.01"], 0, "crap: 2 unit(s), 0 with a score of 4.01 or more"],
])("%s", (_name, [missed, covered], args, code, summary) => {
  const result = single(FOUR + TWO, [...FOUR_LINES, [8, missed!, covered!]], args);
  expect(result.text).toContain(summary);
  expect(result.code).toBe(code);
});

test("the coverage is the ratio of covered instructions, also in a unit with one line", () => {
  expect(single(TWO, [[2, 1, 3]]).text).toContain("2.06 complexity=2 coverage=75% src/main/kotlin/sample/A.kt:2 two");
});

test("getters and functions with a detekt suppression are units", () => {
  const source = 'val size: Int\n  get() = if (flag) 1 else 2\n@Suppress("CyclomaticComplexMethod")\n' + TWO;
  const { text } = single(source, [[3, 0, 5], [5, 5, 0]]);
  expect(text).toContain("complexity=2 coverage=100% src/main/kotlin/sample/A.kt:3 get");
  expect(text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% .*:5 two/);
});

test("the lines of a nested function belong only to this function", () => {
  const source = "fun outer(): Int {\n  fun inner(): Int {\n    return 1\n  }\n  return inner()\n}\n";
  const { text } = single(source, [[4, 2, 0], [6, 0, 2]]);
  expect(text).toMatch(/coverage=100% .*:2 outer/);
  expect(text).toMatch(/coverage=0% .*:3 inner/);
});

test("a function that contains only a function value uses the lines of that value", () => {
  const { text } = single("fun outer(): (Int) -> Int = fun(x: Int): Int { return x }\n", [[2, 0, 4]]);
  expect(text).toMatch(/coverage=100% .* outer/);
  expect(text).toMatch(/coverage=100% .* <anonymous>/);
});

test("a file that is not in the report is not covered", () => {
  const result = crap({
    [SOURCE]: "package sample\nfun a() = 1\n",
    "src/main/kotlin/B.kt": `package other\n${TWO}`,
    [REPORT]: report({ "sample/A.kt": [[2, 0, 1]] }),
  });
  expect(result.code).toBe(1);
  expect(result.text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% src\/main\/kotlin\/B\.kt:2 two/);
});

test.each([
  ["a directory that does not agree with the package", "src/main/kotlin/A.kt", "/* package no */\n// package no\npackage `in`.app\n", "in/app/A.kt"],
  ["the default package", "src/main/kotlin/A.kt", "\n\n\n", "A.kt"],
])("the report agrees with the source file for %s", (_name, file, header, key) => {
  const result = crap({ [file]: header + TWO, [REPORT]: report({ [key]: [[4, 0, 1]] }) });
  expect(result.text).toContain("coverage=100%");
});

test("the default sources are the Kotlin files of each module without the tests", () => {
  const main = [
    "src/main/kotlin/a/build/A.kt", "app/src/main/java/B.kt", "lib/src/commonMain/kotlin/C.kt", "app/src/debug/kotlin/D.kt",
  ];
  const other = [
    "src/test/kotlin/E.kt", "app/src/androidTest/java/F.kt", "lib/src/commonTest/kotlin/G.kt", "src/testFixtures/kotlin/H.kt",
    "buildSrc/src/main/kotlin/I.kt", "app/build/generated/src/main/kotlin/J.kt", ".gradle/src/main/kotlin/K.kt", "L.kt",
  ];
  const files = Object.fromEntries([...main, ...other].map((file) => [file, "fun a() = 1\n"]));
  const { text, code } = crap({ ...files, [REPORT]: report({ "A.kt": [[1, 0, 1]] }) });
  expect(code, text).toBe(0);
  expect(Array.from(text.matchAll(/% (.*):1 a$/gm), ([, file]) => file).sort()).toEqual(main.sort());
});

test("a caller can set the sources and the reports", () => {
  const files = {
    "code/A.kt": TWO, "more/B.kt": TWO, "src/main/kotlin/C.kt": TWO,
    "out/one.xml": report({ "A.kt": [[1, 0, 1]] }), "out/two.xml": report({ "B.kt": [[1, 0, 1]] }),
  };
  const result = crap(files, ["--source", "code more", "--report", "out/*.xml"]);
  expect(result.text).toContain("crap: 2 unit(s), 0 with");
  expect(result.code).toBe(0);
});

test("modules with the same file name use their own report", () => {
  const result = crap({
    "a/src/main/kotlin/Main.kt": TWO, [`a/${REPORT}`]: report({ "Main.kt": [[1, 0, 1]] }),
    "b/src/main/kotlin/Main.kt": TWO, [`b/${REPORT}`]: report({ "Main.kt": [[1, 1, 0]] }),
  });
  expect(result.text).toContain("coverage=100% a/src/main/kotlin/Main.kt");
  expect(result.text).toContain("coverage=0% b/src/main/kotlin/Main.kt");
});

test("the best result of a line counts when a module has more than one report", () => {
  const second = "build/reports/jacoco/integration/report.xml";
  const files = { [SOURCE]: `package sample\n${TWO}`, [REPORT]: report({ "sample/A.kt": [[2, 0, 4]] }) };
  const result = crap({ ...files, [second]: report({ "sample/A.kt": [[2, 4, 0]] }) });
  expect(result.text).toContain("coverage=100%");
});

test("two files cannot use the same coverage data", () => {
  const result = crap({
    "a/src/main/kotlin/Main.kt": TWO, "b/src/main/kotlin/Main.kt": TWO, [REPORT]: report({ "Main.kt": [[1, 0, 1]] }),
  });
  expect(result).toMatchObject({ code: 2, text: expect.stringContaining("b/src/main/kotlin/Main.kt") });
});

test.each<[string, Record<string, string>]>([
  ["there are no Kotlin files", { [REPORT]: report({ "sample/A.kt": [[1, 0, 1]] }) }],
  ["the Kotlin files have no functions", { [SOURCE]: "package sample\nval a = 1\n", [REPORT]: report({ "sample/A.kt": [[2, 0, 1]] }) }],
])("an empty report fails when %s", (_name, files) => {
  expect(crap(files)).toMatchObject({ code: 1, text: expect.stringContaining("the report is empty") });
});

const ok = { [SOURCE]: "package sample\nfun a() = 1\n", [REPORT]: report({ "sample/A.kt": [[2, 0, 1]] }) };
test.each<[string, Record<string, string>, string[], string]>([
  ["a failed coverage command", ok, ["--coverage-command", "false | cat"], "coverage command"],
  ["no coverage report", { [SOURCE]: ok[SOURCE]! }, [], "build/reports/jacoco"],
  ["a report option that finds no file", ok, ["--report", `${REPORT} no.xml`], "no.xml"],
  ["an empty coverage report", { ...ok, [REPORT]: report({}) }, [], "no source files"],
  ["a report that is not from JaCoCo", { ...ok, [REPORT]: "<coverage/>" }, [], "no source files"],
  ["a line with no instruction count", { ...ok, [REPORT]: ok[REPORT]!.replace('ci="1"', 'ci="x"') }, [], "invalid"],
  ["a report of a different project", { ...ok, [REPORT]: report({ "other/A.kt": [[2, 0, 1]] }) }, [], "agrees"],
  ["a bad threshold", ok, ["--threshold", "six"], "threshold"],
])("the check cannot run with %s", (_name, files, args, message) => {
  const result = crap(files, args);
  expect(result.text).toContain(message);
  expect(result.code).toBe(2);
});

test("the check cannot run with a Lizard version without a checksum, or without Python", () => {
  vi.stubEnv("LIZARD_VERSION", "1.26.2");
  expect(crap(ok)).toMatchObject({ code: 2, text: expect.stringContaining("LIZARD_SHA256") });
  vi.stubEnv("LIZARD_VERSION", undefined);
  const bin = makeRepo({ python3: "#!/bin/sh\necho 'Error: sample' >&2\necho '[]'\n" });
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  expect(crap(ok)).toMatchObject({ code: 2, text: expect.stringContaining("Error: sample") });
});

// The input is larger than the pipe buffer. Thus the write always fails when Python stops before it reads the input.
const LARGE_INPUT = Array.from({ length: 100_000 }, (_, index) => `src/main/kotlin/sample/File${index}.kt`);
test.each([
  ["an error message", "echo 'Error: sample' >&2\nexit 0", /exit code 0\n[^]*Error: sample/],
  ["a failure exit code", "echo 'No module named lizard' >&2\nexit 1", /exit code 1\n[^]*No module named lizard/],
  ["no message", "echo '[]'", /EPIPE/],
])("the check shows the cause when Python stops before it reads the input, with %s", (_name, script, message) => {
  const bin = makeRepo({ python3: `#!/bin/sh\n${script}\n` });
  vi.stubEnv("PATH", `${bin}:${process.env.PATH}`);
  expect(() => findLizardUnits(bin, LARGE_INPUT)).toThrow(message);
});

test("the check shows the cause when there is no Python", () => {
  const root = makeRepo({});
  findLizardUnits(root, []); // This call installs Lizard while PATH has all tools.
  vi.stubEnv("PATH", root);
  expect(() => findLizardUnits(root, [])).toThrow("ENOENT");
});

test("the script runs in the local gate, and an empty option selects the default", () => {
  const gradlew = '#!/bin/sh\necho "$*" > calls.log\n[ "$*" = "test jacocoTestReport" ]\n';
  const root = makeRepo({ ...ok, gradlew });
  const options = ["--threshold=", "--coverage-command=", "--report=", "--source="];
  const pass = runScript("crap-kotlin.sh", options, {}, root);
  expect(pass).toMatchObject({ status: 0, output: expect.stringContaining("crap: 1 unit(s), 0 with a score of 6") });
  expect(existsSync(join(root, "calls.log"))).toBe(true);
  expect(runScript("crap-kotlin.sh", ["--threshold=1"], {}, root).status).toBe(1);
});

test("the threshold self-test checks both failing units", () => {
  const files = (missed: number) => ({
    [SOURCE]: `package sample\n${FOUR}${TWO}`, [REPORT]: report({ "sample/A.kt": [...FOUR_LINES, [8, missed, 1 - missed]] }),
  });
  const selftest = (missed: number) =>
    runScript("selftest-crap-kotlin.sh", [makeRepo(files(missed)), "--coverage-command=true"]);
  expect(selftest(1)).toMatchObject({ status: 0 });
  expect(selftest(0).status).toBe(1);
});
