import { expect, test } from "vitest";
import { lcovCoverage, parseLcov } from "../src/crap/lcov.ts";

const report = (...lines: string[]) => ["TN:", "SF:src/a.ts", ...lines, "end_of_record", ""].join("\n");
const parseOne = (...lines: string[]) => parseLcov(report(...lines)).get("src/a.ts")!;

// Makes a unit with a body from the first line to the last line.
const unit = (first: number, last: number, line = first) => ({
  line, body: { start: { line: first, column: 10 }, end: { line: last, column: 1 } },
});

test("the parser reads the lines and the functions of each file", () => {
  const files = parseLcov(`${report("FN:1,f", "FN:5,9,g", "FNDA:2,f", "FNDA:0,g", "DA:2,3", "DA:6,0,hash", "LF:2")}SF:src/b.ts\nDA:1,1\n`);
  expect([...files.keys()]).toEqual(["src/a.ts", "src/b.ts"]);
  expect(files.get("src/a.ts")).toEqual({
    lines: new Map([[2, 3], [6, 0]]),
    functions: [{ name: "f", line: 1, hits: 2 }, { name: "g", line: 5, hits: 0 }],
  });
});

test("functions with the same name keep their own hits", () => {
  const { functions } = parseOne("FN:1,get", "FN:5,get", "FNDA:0,get", "FNDA:4,get");
  expect(functions.map(({ hits }) => hits)).toEqual([0, 4]);
});

test.each([
  "DA:1,-1", "DA:1", "DA:x,1", "DA:1,", "DA:0,1", "DA:9007199254740992,1", "DA:1,9007199254740992",
  "FN:f", "FN:0,f", "FNDA:-1,f", "FNDA:1,unknown",
])("the record %s is an error", (line) => {
  expect(() => parseOne(line)).toThrow(line);
});

test("a record outside a file section is an error", () => {
  expect(() => parseLcov("DA:1,1\n")).toThrow("DA:1,1");
  expect(() => parseLcov(report("DA:1,0") + "DA:1,1\n")).toThrow("DA:1,1");
});

test("a repeated file or line cannot replace the original count", () => {
  expect(() => parseLcov(report() + report())).toThrow("src/a.ts");
  expect(() => parseOne("DA:1,0", "DA:1,1")).toThrow("DA:1,1");
});

test("the coverage of a unit is the ratio of its covered lines", () => {
  const file = parseOne("DA:2,1", "DA:3,0", "DA:12,1", "DA:30,1");
  expect(lcovCoverage([unit(1, 5), unit(11, 13), unit(20, 22)], file)).toEqual([0.5, 1, 0]);
});

test("the lines of a nested unit do not count for the outer unit", () => {
  const file = parseOne("DA:2,1", "DA:3,1", "DA:4,0", "DA:5,0", "DA:7,1");
  expect(lcovCoverage([unit(1, 8), unit(3, 6)], file)).toEqual([1, 1 / 3]);
});

test("a unit without a call has no coverage, also when it shares a covered line", () => {
  const file = parseOne("FN:1,outer", "FN:2,(anonymous_1)", "FNDA:1,outer", "FNDA:0,(anonymous_1)", "DA:2,1");
  expect(lcovCoverage([unit(1, 3), unit(2, 2)], file)).toEqual([1, 0]);
});

test("the function record of a unit with a decorator is between its first line and its body", () => {
  const file = parseOne("FN:2,m", "FNDA:0,m", "DA:3,1");
  expect(lcovCoverage([unit(2, 4, 1)], file)).toEqual([0]);
});
