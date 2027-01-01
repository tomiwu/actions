import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { runRustCrap } from "../src/crap/rust.ts";
import { makeRepo, runScript } from "./helpers.ts";

// The fake tools have the pinned versions. Thus the script uses them from PATH.
const LLVM_COV = `#!/usr/bin/env bash
set -eu
if [[ $2 == --version ]]; then echo "cargo-llvm-cov 0.9.4"; exit; fi
echo "$*" >> calls.log
[[ -z \${LLVM_COV_STATUS:-} ]] || exit "$LLVM_COV_STATUS"
while [[ $1 != --output-path ]]; do shift; done
printf 'SF:src/lib.rs\\nend_of_record\\n' > "$2"
`;
const CARGO_CRAP = `#!/usr/bin/env node
const { writeSync } = require("node:fs");
const args = process.argv.slice(2);
if (args.includes("--version")) {
  console.log("cargo-crap 0.13.0");
} else {
  const { SCORES = "", REPORT, CARGO_CRAP_STATUS = "0" } = process.env;
  const entries = SCORES.split(" ").filter(Boolean).map((crap, index) => ({
    file: "src/lib.rs", function: "unit" + index, line: index + 1, cyclomatic: 1, coverage: index ? 50 : null, crap: Number(crap),
  }));
  writeSync(2, "args: " + args.join(" ") + "\\n");
  writeSync(1, REPORT ?? JSON.stringify({ version: "0.13.0", entries }));
  process.exitCode = Number(CARGO_CRAP_STATUS);
}
`;
const CARGO = '#!/bin/sh\nname=$1\nexec "cargo-$name" "$@"\n';

let env: Record<string, string>;
beforeEach(() => {
  vi.unstubAllEnvs();
  const tools = makeRepo({ cargo: CARGO, "cargo-llvm-cov": LLVM_COV, "cargo-crap": CARGO_CRAP });
  env = { PATH: `${tools}:${process.env.PATH}`, TOOLS_DIR: join(tools, "cache") };
  for (const name of ["CARGO_LLVM_COV", "CARGO_CRAP"]) {
    for (const suffix of ["VERSION", "SHA256"]) vi.stubEnv(`${name}_${suffix}`, undefined);
  }
});

function crap(scores: string, args: string[] = [], extra: Record<string, string> = {}, files: Record<string, string> = {}) {
  const root = makeRepo(files);
  for (const [key, value] of Object.entries({ ...env, SCORES: scores, ...extra })) vi.stubEnv(key, value);
  return { ...runRustCrap(["--root", root, ...args]), root };
}

test.each([
  ["5.99", [], 0],
  ["6", [], 1],
  ["3.99", ["--threshold", "4"], 0],
  ["4", ["--threshold", "4"], 1],
  ["4", ["--threshold", "4.5"], 0],
])("a unit with score %s and the options %j gives the code %i", (score, args, code) => {
  const result = crap(`0 ${score}`, args);
  expect(result.code, result.text).toBe(code);
  expect(result.text).toContain(`crap: 2 unit(s), ${code} with a score of ${args[1] ?? "6"} or more`);
});

test("the default commands measure the full workspace, and missing coverage is not covered", () => {
  const { root, text } = crap("2");
  const lcov = "target/crap/lcov.info";
  expect(readFileSync(join(root, "calls.log"), "utf8")).toBe(`llvm-cov --workspace --lcov --output-path ${lcov}\n`);
  expect(text).toContain(`args: crap --workspace --lcov ${lcov} --missing pessimistic --all-rows --format json`);
  expect(text).toContain("complexity=1 coverage=0% src/lib.rs:1 unit0");
});

test("the script runs in the local gate, and an empty option selects the default", () => {
  const options = ["--threshold=", "--coverage-command=", "--lcov="];
  const pass = runScript("crap-rust.sh", options, { ...env, SCORES: "5" }, makeRepo({}));
  expect(pass).toMatchObject({ status: 0, output: expect.stringContaining("crap: 1 unit(s), 0 with") });
  expect(runScript("crap-rust.sh", ["--threshold=5"], { ...env, SCORES: "5" }, makeRepo({})).status).toBe(1);
});

test("a caller can replace the coverage command and the report file", () => {
  const command = 'cargo llvm-cov --lcov --output-path "$LCOV_FILE" && echo done > note.log';
  const { root, code, text } = crap("1", ["--lcov", "my data/a.info", "--coverage-command", command]);
  expect(code, text).toBe(0);
  expect(existsSync(join(root, "my data/a.info"))).toBe(true);
  expect(existsSync(join(root, "note.log"))).toBe(true);
  expect(text).toContain("--lcov my data/a.info ");
});

test("an existing report is sufficient when the coverage command does nothing", () => {
  const files = { "target/crap/lcov.info": "SF:src/lib.rs\n" };
  expect(crap("1", ["--coverage-command", "true"], {}, files).code).toBe(0);
});

test("the local gate does not create a missing project and check its parent", () => {
  const root = join(makeRepo({ "Cargo.toml": "" }), "missing");
  const result = runScript("crap-rust.sh", ["--root", root], { ...env, SCORES: "1" });
  expect(result.status, result.output).toBe(2);
  expect(existsSync(root)).toBe(false);
});

test("the exit code 1 of cargo-crap is not an error, because a configuration file can set its gate", () => {
  expect(crap("7", [], { CARGO_CRAP_STATUS: "1" }).code).toBe(1);
  expect(crap("5", [], { CARGO_CRAP_STATUS: "1" }).code).toBe(0);
});

test("an empty report fails", () => {
  expect(crap("")).toMatchObject({ code: 1, text: expect.stringContaining("the report is empty") });
});

const entry = { file: "a.rs", function: "a", line: 1, cyclomatic: 1, coverage: 1, crap: 1 };
test.each<[keyof typeof entry, unknown]>([
  ["file", ""], ["function", undefined], ["line", 0], ["cyclomatic", -1],
  ["coverage", undefined], ["coverage", -1], ["coverage", 101], ["crap", -1], ["crap", null],
])("the gate rejects an invalid %s: %s", (field, value) => {
  const REPORT = JSON.stringify({ entries: [entry, { ...entry, [field]: value }] });
  const result = crap("", [], { REPORT });
  expect(result.code, result.text).toBe(2);
  expect(result.text).toContain("invalid cargo-crap report");
});

test.each<[string, string[], Record<string, string>, string]>([
  ["failed tests", [], { LLVM_COV_STATUS: "101" }, "coverage command"],
  ["a failed command before a pipe", ["--coverage-command", "false | cat"], {}, "coverage command"],
  ["no coverage report", ["--coverage-command", "true"], {}, "target/crap/lcov.info"],
  ["an empty coverage report", ["--coverage-command", 'echo > "$LCOV_FILE"'], {}, "no source files"],
  ["an empty source path", ["--coverage-command", 'echo "SF: " > "$LCOV_FILE"'], {}, "no source files"],
  ["a cargo-crap error", [], { CARGO_CRAP_STATUS: "2" }, "cargo-crap"],
  ["a report that is not JSON", [], { REPORT: "x" }, "cargo-crap"],
  ["a report with no entries field", [], { REPORT: "{}" }, "cargo-crap"],
  ["a bad threshold", ["--threshold", "six"], {}, "threshold"],
  ["a version without a checksum", [], { CARGO_CRAP_VERSION: "0.12.0" }, "CARGO_CRAP_SHA256"],
])("the check cannot run with %s", (_name, args, extra, message) => {
  const result = crap("1", args, extra);
  expect(result.text).toContain(message);
  expect(result.code).toBe(2);
});

test.each([
  ["4 6", 0],
  ["3 6", 1],
  ["5 6", 1],
])("the threshold self-test checks both failing units for scores %s", (scores, status) => {
  const result = runScript("selftest-crap-rust.sh", [makeRepo({})], { ...env, SCORES: scores });
  expect(result.status, result.output).toBe(status);
});
