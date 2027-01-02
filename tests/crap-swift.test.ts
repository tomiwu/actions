import { existsSync, mkdirSync, symlinkSync } from "node:fs";
import { dirname, join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { runSwiftCrap } from "../src/crap/swift.ts";
import { makeRepo, runScript } from "./helpers.ts";

beforeEach(() => {
  for (const name of ["LIZARD_VERSION", "LIZARD_SHA256", "PYGMENTS_VERSION", "PYGMENTS_SHA256"]) vi.stubEnv(name, undefined);
  return () => vi.unstubAllEnvs();
});

const SOURCE = "Sources/Sample/A.swift";
const REPORT = ".build/debug/codecov/Sample.json";

// The line, the column and the count of a region.
type Region = [number, number, number];

/** Makes a report in the format of llvm-cov. ROOT becomes the project directory. */
function llvm(files: Record<string, Region[]>) {
  const entries = Object.entries(files).map(([file, regions]) => ({
    filename: `ROOT/${file}`,
    // After each region entry there is a segment that is not an entry, a gap and a skipped region without a count. They must not count.
    segments: regions.flatMap(([line, column, count]) => [
      [line, column, count, true, true, false], [line, column + 1, 0, true, false, false], [line, column + 2, 0, true, true, true],
      [line, column + 3, 0, false, true, false],
    ]),
  }));
  return JSON.stringify({ type: "llvm.coverage.json.export", version: "3.0.1", data: [{ files: entries }] });
}

/** Makes a report in the format of `xccov view --archive --json`. A line without a count is not executable. */
function xccov(files: Record<string, (number | null)[]>) {
  return JSON.stringify(Object.fromEntries(Object.entries(files).map(([file, counts]) => [`ROOT/${file}`, counts.map((count, index) =>
    count === null ? { line: index + 1, isExecutable: false } : { line: index + 1, isExecutable: true, executionCount: count })])));
}

/** Runs the check on existing reports. Thus the tests need no Swift toolchain. */
function crap(files: Record<string, string>, args: string[] = []) {
  const root = makeRepo(files);
  return runSwiftCrap(["--root", root, "--coverage-command", `find . -name '*.json' -exec sed -i.bak "s#ROOT#$PWD#g" {} +`, ...args]);
}

const FOUR = `func four(_ x: Int) -> Int {
  if x < 1 { return 1 }
  if x < 2 { return 2 }
  return x < 3 ? 3 : 4
}
`;
const FOUR_REGIONS: Region[] = [[1, 28, 4], [2, 12, 1], [3, 12, 1], [4, 18, 1], [4, 22, 1]];
const TWO = "func two(_ x: Int) -> Int { x < 0 ? 1 : 2 }\n";

const single = (source: string, regions: Region[], args: string[] = []) =>
  crap({ [SOURCE]: source, [REPORT]: llvm({ [SOURCE]: regions }) }, args);

test.each([
  ["a unit with the score 4 and the default limit", 1, [], 0, "crap: 2 unit(s), 0 with a score of 6 or more"],
  ["a unit with the score 6 and the default limit", 0, [], 1, "crap: 2 unit(s), 1 with a score of 6 or more"],
  ["a limit above the score", 0, ["--threshold", "6.01"], 0, "crap: 2 unit(s), 0 with a score of 6.01 or more"],
  ["a limit equal to the score", 1, ["--threshold", "4"], 1, "crap: 2 unit(s), 1 with a score of 4 or more"],
])("%s", (_name, count, args, code, summary) => {
  const result = single(FOUR + TWO, [...FOUR_REGIONS, [6, 27, count]], args);
  expect(result.text).toContain(summary);
  expect(result.code).toBe(code);
});

test("the coverage is the ratio of covered regions, also in a unit with one line", () => {
  const { text } = single(TWO, [[1, 27, 3], [1, 37, 3], [1, 41, 0], [1, 43, 1]]);
  expect(text).toContain("2.06 complexity=2 coverage=75% Sources/Sample/A.swift:1 two");
});

test("computed properties and initializers are units, and optional types do not add complexity", () => {
  const source = "struct A {\n  var a: Int?\n  var b: Int { a == nil ? 1 : 2 }\n  init?(_ a: Int?) { self.a = a }\n}\n";
  const { text } = single(source, [[3, 14, 1], [4, 20, 0]]);
  expect(text).toMatch(/complexity=2 coverage=100% .*:3 b/);
  expect(text).toMatch(/complexity=1 coverage=0% .*:4 init/);
});

test("the lines of a nested function belong only to this function", () => {
  const source = "func outer() -> Int {\n  func inner() -> Int {\n    return 1\n  }\n  return 2\n}\n";
  const { text } = single(source, [[1, 21, 1], [2, 23, 0]]);
  expect(text).toMatch(/coverage=100% .*:1 outer/);
  expect(text).toMatch(/coverage=0% .*:2 inner/);
});

test("a file that is not in the report is not covered", () => {
  const result = crap({ [SOURCE]: "func a() {}\n", "Sources/B.swift": TWO, [REPORT]: llvm({ [SOURCE]: [[1, 10, 1]] }) });
  expect(result.code).toBe(1);
  expect(result.text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% Sources\/B\.swift:1 two/);
});

test("the default sources are all Swift files without tests, manifests and build output", () => {
  const main = ["Sources/A/A.swift", "App/Views/B.swift", "Modules/Core/Sources/Core/C.swift", "Sources/build/D.swift", "Plugins/Latests.swift"];
  const other = [
    "Package.swift", "Package@swift-6.0.swift", "Tests/ATests/E.swift", "AppUITests/F.swift", ".build/checkouts/x/G.swift",
    "build/H.swift", "DerivedData/I.swift", "Pods/J/J.swift", "Carthage/Checkouts/K.swift", "Modules/Core/Tests/L.swift",
  ];
  const files = Object.fromEntries([...main, ...other].map((file) => [file, "func a() {}\n"]));
  const { text, code } = crap({ ...files, [REPORT]: llvm({ "Sources/A/A.swift": [[1, 10, 1]] }) });
  expect(code, text).toBe(0);
  expect(Array.from(text.matchAll(/% (.*):1 a$/gm), ([, file]) => file).sort()).toEqual(main.sort());
});

test("a caller can set the sources and the reports, and the best result of a line counts", () => {
  const files = {
    "code/A.swift": TWO, "more/B.swift": TWO, "Sources/C.swift": TWO,
    "out/one.json": llvm({ "code/A.swift": [[1, 27, 1]], "more/B.swift": [[1, 27, 0]] }),
    "out/two.json": xccov({ "code/A.swift": [0], "more/B.swift": [2] }),
  };
  const result = crap(files, ["--source", "code more", "--report", "out/*.json"]);
  expect(result.text).toContain("crap: 2 unit(s), 0 with");
  expect(result.code).toBe(0);
});

test("the report agrees with the sources when the project path is a symbolic link", () => {
  const root = makeRepo({ "real/Sources/A.swift": TWO });
  symlinkSync(join(root, "real"), join(root, "link"));
  const report = join(root, "link", REPORT);
  mkdirSync(dirname(report), { recursive: true });
  const text = llvm({ "Sources/A.swift": [[1, 27, 1]] }).replaceAll("ROOT", join(root, "link"));
  const command = `cat > ${REPORT} <<'JSON'\n${text}\nJSON`;
  expect(runSwiftCrap(["--root", join(root, "link"), "--coverage-command", command]).text).toContain("coverage=100%");
});

const XCRUN = '#!/bin/sh\n[ "$*" = "xccov view --archive --json $5" ] && cat "$5/data.json"\n';

test("the check reads a result bundle of Xcode", () => {
  const files = { "App/A.swift": FOUR + TWO, "build/T.xcresult/data.json": xccov({ "App/A.swift": [4, 1, 1, 0, null, 0] }) };
  vi.stubEnv("PATH", `${makeRepo({ xcrun: XCRUN })}:${process.env.PATH}`);
  const { text, code } = crap(files, ["--report", "build/*.xcresult"]);
  expect(text).toMatch(/complexity=4 coverage=75% .*:1 four/);
  expect(text).toMatch(/FAIL +6\.00 complexity=2 coverage=0% .*:6 two/);
  expect(code).toBe(1);
});

test("a failed xccov command stops the check", () => {
  const files = { "App/A.swift": TWO, "T.xcresult/data.json": "{}" };
  vi.stubEnv("PATH", `${makeRepo({ xcrun: "#!/bin/sh\necho 'no coverage data' >&2\nexit 1\n" })}:${process.env.PATH}`);
  expect(crap(files, ["--report", "T.xcresult"])).toMatchObject({ code: 2, text: expect.stringContaining("no coverage data") });
});

test.each<[string, Record<string, string>]>([
  ["there are no Swift files", { [REPORT]: llvm({ [SOURCE]: [[1, 1, 1]] }) }],
  ["the Swift files have no functions", { [SOURCE]: "let a = 1\n", [REPORT]: llvm({ [SOURCE]: [[1, 1, 1]] }) }],
])("an empty report fails when %s", (_name, files) => {
  expect(crap(files)).toMatchObject({ code: 1, text: expect.stringContaining("the report is empty") });
});

const ok = { [SOURCE]: "func a() {}\n", [REPORT]: llvm({ [SOURCE]: [[1, 10, 1]] }) };
test.each<[string, Record<string, string>, string[], string]>([
  ["a failed coverage command", ok, ["--coverage-command", "false | cat"], "coverage command"],
  ["no coverage report", { [SOURCE]: ok[SOURCE]! }, [], ".build/debug/codecov"],
  ["a report option that finds no file", ok, ["--report", `${REPORT} no.json`], "no.json"],
  ["an empty coverage report", { ...ok, [REPORT]: llvm({}) }, [], "no source files"],
  ["an empty Xcode report", { ...ok, [REPORT]: "{}" }, [], "no source files"],
  ["a report that is not JSON", { ...ok, [REPORT]: "<coverage/>" }, [], `invalid coverage report ${REPORT}`],
  ["a report with a different format", { ...ok, [REPORT]: '{"targets":[{"files":[]}]}' }, [], `invalid coverage report ${REPORT}`],
  ["a report without segments", { ...ok, [REPORT]: ok[REPORT]!.replace("segments", "no") }, [], `invalid coverage report ${REPORT}`],
  ["a region without a count", { ...ok, [REPORT]: ok[REPORT]!.replace("[1,10,1,", '[1,10,"x",') }, [], `invalid coverage report ${REPORT}`],
  ["a report of a different project", { ...ok, [REPORT]: llvm({ "../B.swift": [[1, 1, 1]] }) }, [], "agrees"],
  ["a bad threshold", ok, ["--threshold", "six"], "threshold"],
])("the check cannot run with %s", (_name, files, args, message) => {
  const result = crap(files, args);
  expect(result.text).toContain(message);
  expect(result.code).toBe(2);
});

test("the script runs in the local gate, and an empty option selects the default", () => {
  const swift = '#!/bin/sh\necho "$*" > calls.log\n[ "$*" = "test --enable-code-coverage" ] && sed -i.bak "s#ROOT#$PWD#" .build/debug/codecov/Sample.json\n';
  const root = makeRepo({ ...ok, "bin/swift": swift });
  const env = { PATH: `${root}/bin:${process.env.PATH}` };
  const pass = runScript("crap-swift.sh", ["--threshold=", "--coverage-command=", "--report=", "--source="], env, root);
  expect(pass).toMatchObject({ status: 0, output: expect.stringContaining("crap: 1 unit(s), 0 with a score of 6") });
  expect(existsSync(join(root, "calls.log"))).toBe(true);
  expect(runScript("crap-swift.sh", ["--threshold=1"], env, root).status).toBe(1);
});

test("the threshold self-test checks both failing units", () => {
  const selftest = (count: number) => {
    const regions: Region[] = [...FOUR_REGIONS, [6, 27, count]];
    const root = makeRepo({ [SOURCE]: FOUR + TWO, "raw.json": llvm({ [SOURCE]: regions }) });
    const command = `mkdir -p .build/debug/codecov && sed "s#ROOT#$PWD#g" raw.json > ${REPORT}`;
    return runScript("selftest-crap-swift.sh", [root, `--coverage-command=${command}`]);
  };
  expect(selftest(0)).toMatchObject({ status: 0 });
  expect(selftest(1).status).toBe(1);
});
