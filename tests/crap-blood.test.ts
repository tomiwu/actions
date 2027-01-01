import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { runBloodCrap } from "../src/crap/blood.ts";
import { makeRepo, runScript } from "./helpers.ts";

// The fake compiler writes a program that is the file `program` of the source repository.
const BLOOD = `#!/usr/bin/env bash
set -eu
if [[ $1 == --version ]]; then echo "blood \${BLOOD_RELEASE:-0.0.30}"; exit; fi
echo "$BLOOD_TOOLCHAIN $*" >> "$LOG"
[[ -z \${BUILD_STATUS:-} ]] || exit "$BUILD_STATUS"
while [[ $1 != -o ]]; do shift; done
cp program "$2"
`;
const CRAP4BLOOD = `#!/usr/bin/env bash
echo "crap4blood $* bloodwork=$(bloodwork 2> /dev/null || echo none)" >> "$LOG"
exit "\${CRAP_STATUS:-0}"
`;

let env: Record<string, string>;
let log: string;

/** Makes a repository with one commit and gives its path and the commit. */
function makeSource(program: string) {
  const root = makeRepo({ program });
  const git = (...args: string[]) => execFileSync("git", ["-C", root, "-c", "user.name=a", "-c", "user.email=a@example.com", ...args], { encoding: "utf8" });
  git("add", ".");
  git("commit", "-qm", "program");
  return { root, commit: git("rev-parse", "HEAD").trim() };
}

beforeEach(() => {
  vi.unstubAllEnvs();
  const tools = makeRepo({ blood: BLOOD });
  const crap4blood = makeSource(CRAP4BLOOD);
  const bloodwork = makeSource("#!/bin/sh\necho ready\n");
  log = join(tools, "calls.log");
  env = {
    PATH: `${tools}:${process.env.PATH}`, TOOLS_DIR: join(tools, "cache"), LOG: log, BLOOD_TOOLCHAIN: "",
    CRAP4BLOOD_VERSION: crap4blood.commit, BLOODWORK_VERSION: bloodwork.commit,
    // Git reads the local repositories. Thus the tests do not use the network.
    GIT_CONFIG_COUNT: "2",
    GIT_CONFIG_KEY_0: `url.${crap4blood.root}.insteadOf`, GIT_CONFIG_VALUE_0: "https://github.com/tomiwu/crap4blood",
    GIT_CONFIG_KEY_1: `url.${bloodwork.root}.insteadOf`, GIT_CONFIG_VALUE_1: "https://github.com/gothammm/bloodwork",
  };
});

function crap(args: string[] = [], extra: Record<string, string> = {}) {
  for (const [key, value] of Object.entries({ ...env, ...extra })) vi.stubEnv(key, value);
  const error = vi.spyOn(console, "error").mockImplementation(() => {});
  const code = runBloodCrap(["--root", makeRepo({}), ...args]);
  const calls = existsSync(log) ? readFileSync(log, "utf8").trim().split("\n") : [];
  return { code, calls, error: error.mock.calls.flat().join("\n") };
}

test("the check builds both tools with the installed toolchain and gives crap4blood the default limit", () => {
  const { code, calls } = crap();
  expect(code).toBe(0);
  expect(calls).toEqual([
    expect.stringMatching(/^local build crap4blood\.main --release -o /),
    expect.stringMatching(/^local build bloodwork\.main --release -o /),
    "crap4blood . --threshold 6 bloodwork=ready",
  ]);
});

test.each([["0", 0], ["1", 1], ["2", 2], ["101", 2]])("the crap4blood exit code %s gives the code %i", (status, code) => {
  expect(crap([], { CRAP_STATUS: status }).code).toBe(code);
});

test("the caller sets the limit, and an LCOV report makes bloodwork unnecessary", () => {
  const { calls } = crap(["--threshold", "4.5", "--lcov", "my data/a.info"]);
  expect(calls).toEqual([
    expect.stringContaining("build crap4blood.main"),
    "crap4blood . --threshold 4.5 --lcov my data/a.info bloodwork=none",
  ]);
});

test("a toolchain of the setup action also builds the tools", () => {
  expect(crap([], { BLOOD_TOOLCHAIN: "0.0.31" }).calls[0]).toMatch(/^0\.0\.31 build /);
});

test("a second check uses the same programs, and a different Blood version builds them again", () => {
  expect(crap().calls).toHaveLength(3);
  expect(crap().calls).toHaveLength(4);
  expect(crap([], { BLOOD_RELEASE: "0.0.31" }).calls).toHaveLength(7);
});

test("the script runs in the local gate, and an empty option selects the default", () => {
  const options = ["--threshold=", "--lcov="];
  expect(runScript("crap-blood.sh", options, { ...env, LOG: log }, makeRepo({})).status).toBe(0);
  expect(readFileSync(log, "utf8")).toContain("crap4blood . --threshold 6 bloodwork=ready\n");
  expect(runScript("crap-blood.sh", options, { ...env, CRAP_STATUS: "1" }, makeRepo({})).status).toBe(1);
});

test.each<[string, string[], Record<string, string>, string]>([
  ["a bad threshold", ["--threshold", "six"], {}, "threshold"],
  ["a missing project", ["--root", "/missing"], {}, "/missing"],
  ["a version that is not a full commit", [], { CRAP4BLOOD_VERSION: "main" }, "CRAP4BLOOD_VERSION"],
  ["an unknown commit", [], { BLOODWORK_VERSION: "0".repeat(40) }, "git"],
  ["a failed build", [], { BUILD_STATUS: "1" }, "blood"],
])("the check cannot run with %s", (_name, args, extra, message) => {
  const result = crap(args, extra);
  expect(result.code).toBe(2);
  expect(result.error).toContain(message);
});

test("a failed build leaves no program and no temporary directory", () => {
  expect(crap([], { BUILD_STATUS: "1" }).code).toBe(2);
  expect(readdirSync(env.TOOLS_DIR!)).toEqual([]);
});

// The fake program replaces crap4blood in the threshold self-test.
const SCORES = `#!/usr/bin/env node
const limit = Number(process.argv[4]);
const scores = process.env.SCORES.split(" ").map(Number);
const failed = scores.filter((score) => score >= limit).length;
console.log(failed ? \`FAIL \${failed}/2 functions have CRAP >= \${limit.toFixed(2)}\` : "PASS 2 functions");
process.exitCode = failed ? 1 : 0;
`;
test.each([["4 6", 0], ["3 6", 1], ["5 6", 1], ["4 7", 1]])("the threshold self-test checks both units for scores %s", (scores, status) => {
  const source = makeSource(SCORES);
  const result = runScript("selftest-crap-blood.sh", [makeRepo({})], {
    ...env, SCORES: scores, CRAP4BLOOD_VERSION: source.commit, GIT_CONFIG_KEY_0: `url.${source.root}.insteadOf`,
  });
  expect(result.status, result.output).toBe(status);
});
