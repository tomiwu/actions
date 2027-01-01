import { createHash } from "node:crypto";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { runScalaCrap } from "../src/crap/scala.ts";
import { makeRepo, runScript } from "./helpers.ts";

// crap4s v0.2.1 fails only when a score is above its threshold. The fake tool does the same.
const FAKE = `#!/usr/bin/env node
const { SCORES = "", CRAP4S_STATUS, CRAP4S_SUMMARY } = process.env;
const args = process.argv.slice(2);
const limit = Number(args[args.indexOf("--threshold") + 1]);
const scores = SCORES.split(" ").filter(Boolean).map(Number);
const failed = scores.filter((score) => score > limit).length;
console.log("args: " + args.join(" "));
const summary = failed ? "FAIL " + failed + "/" + scores.length : "PASS " + scores.length;
console.log(CRAP4S_SUMMARY ?? summary + " max=1.00");
console.error("Warning: sample");
process.exitCode = CRAP4S_STATUS ? Number(CRAP4S_STATUS) : failed ? 1 : 0;
`;
const CURL = '#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\ncp "$FAKE_TOOL" "$2"\n';

let env: Record<string, string>;
beforeEach(() => {
  vi.unstubAllEnvs();
  const tools = makeRepo({ crap4s: FAKE, curl: CURL });
  env = {
    PATH: `${tools}:${process.env.PATH}`,
    FAKE_TOOL: join(tools, "crap4s"),
    TOOLS_DIR: join(tools, "cache"),
    CRAP4S_SHA256: createHash("sha256").update(FAKE).digest("hex"),
  };
});

const TASTY = "target/crap/classes/a.tasty";

function crap(scores: string, args: string[] = [], extra: Record<string, string> = {}, files = [TASTY]) {
  const root = makeRepo(Object.fromEntries(files.map((file) => [file, ""])));
  for (const [key, value] of Object.entries({ ...env, SCORES: scores, ...extra })) vi.stubEnv(key, value);
  return { ...runScalaCrap(["--root", root, ...args]), root };
}

test.each([
  ["5.99", [], 0],
  ["6", [], 1],
  ["3.99", ["--threshold", "4"], 0],
  ["4", ["--threshold", "4"], 1],
  ["4", ["--threshold", "4.5"], 0],
  ["0.1", ["--threshold", "0.1"], 1],
  ["1e-7", ["--threshold", "1e-7"], 1],
])("a unit with score %s and the options %j gives the code %i", (score, args, code) => {
  const result = crap(`0 ${score}`, args);
  expect(result.code, result.text).toBe(code);
  const limit = args[1] ?? "6";
  expect(result.text).toContain(`crap: 2 unit(s), ${code} with a score of ${limit} or more`);
  expect(result.text).toContain("Warning: sample");
});

test("the script runs in the local gate, and an empty option selects the default", () => {
  const root = makeRepo({ [TASTY]: "" });
  const options = ["--threshold=", "--tasty=", "--coverage=", "--classpath-file=", "--build-tool="];
  const pass = runScript("crap-scala.sh", options, { ...env, SCORES: "5" }, root);
  expect(pass).toMatchObject({ status: 0, output: expect.stringContaining("crap: 1 unit(s), 0 with") });
  expect(runScript("crap-scala.sh", ["--threshold=5"], { ...env, SCORES: "5" }, root).status).toBe(1);
});

test("an empty report fails", () => {
  expect(crap("")).toMatchObject({ code: 1, text: expect.stringContaining("the report is empty") });
});

test.each([
  ["4 6", 0],
  ["3 6", 1],
  ["5 6", 1],
])("the threshold self-test checks both failing units for scores %s", (scores, status) => {
  const root = makeRepo({ [TASTY]: "" });
  const result = runScript("selftest-crap-scala.sh", [root], { ...env, SCORES: scores });
  expect(result.status, result.output).toBe(status);
});

test.each<[string, string[], Record<string, string>, string[], string]>([
  ["no TASTy files", [], {}, [], "no TASTy files"],
  ["a crap4s error", [], { CRAP4S_STATUS: "2" }, [TASTY], "crap4s"],
  ["a broken tool with no summary", [], { CRAP4S_SUMMARY: "" }, [TASTY], "crap4s"],
  ["a broken tool that stops with the code 1", [], { CRAP4S_SUMMARY: "", CRAP4S_STATUS: "1" }, [TASTY], "crap4s"],
  ["an invalid score", [], { CRAP4S_SUMMARY: "PASS 1 max=NaN" }, [TASTY], "crap4s"],
  ["a failure with no failed units", [], { CRAP4S_SUMMARY: "FAIL 0/1 max=1.00" }, [TASTY], "crap4s"],
  ["an incomplete final report", [], { CRAP4S_SUMMARY: "PASS 1 max=1.00\n\nFAIL" }, [TASTY], "crap4s"],
  ["a summary that does not agree with the exit code", [], { CRAP4S_STATUS: "1" }, [TASTY], "crap4s"],
  ["a bad threshold", ["--threshold", "six"], {}, [TASTY], "threshold"],
  ["a threshold of 0", ["--threshold", "0"], {}, [TASTY], "threshold"],
  ["an unknown build tool", ["--build-tool", "toString"], {}, [TASTY], "toString"],
  ["a version without a checksum", [], { CRAP4S_VERSION: "v0.2.0", CRAP4S_SHA256: "" }, [TASTY], "CRAP4S_SHA256"],
])("the check cannot run with %s", (_name, args, extra, files, message) => {
  const result = crap("1", args, extra, files);
  expect(result.text).toContain(message);
  expect(result.code).toBe(2);
});

test.each([
  ["scala-cli", [TASTY], ["target/crap/classes"]],
  ["sbt", [
    "core/target/scala-3.10.1/classes/a/b.tasty", "core/target/scala-3.10.1/test-classes/b.tasty",
    "core/target/scala-3.10.1/classes/a/classes/c.tasty", "target/out/jvm/scala-3.10.1/app/classes/a.tasty",
    "project/target/scala-3/classes/build.tasty", "java/target/classes/a.class",
  ], ["core/target/scala-3.10.1/classes", "target/out/jvm/scala-3.10.1/app/classes"]],
  ["mill", [
    "out/a/compile.dest/classes/a.tasty", "out/a/b/compile.dest/classes/a.tasty",
    "out/a/test/compile.dest/classes/a.tasty", "out/mill-build/compile.dest/classes/a.tasty",
  ], ["out/a/b/compile.dest/classes", "out/a/compile.dest/classes"]],
])("the default directories for %s contain only the main code", (tool, files, directories) => {
  const { text } = crap("1", ["--build-tool", tool], {}, files);
  const tasty = directories.map((directory) => `--tasty ${directory} `).join("");
  expect(text).toContain(`args: ${tasty}--coverage target/crap/coverage --classpath-file target/crap/classpath.txt`);
});

test("a caller can set each input of crap4s", () => {
  const args = ["--tasty", "a b", "--tasty", "c", "--coverage", "d e", "--classpath-file", "f.txt"];
  const { text } = crap("1", args, {}, []);
  expect(text).toContain("args: --tasty a --tasty b --tasty c --coverage d --coverage e --classpath-file f.txt");
});
