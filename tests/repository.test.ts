import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { gitFiles } from "../src/lint.ts";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const checks = ["actionlint", "zizmor", "shellcheck", "test", "crap"];
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const ciText = read(".github/workflows/ci.yml");
const ci = parse(ciText);

test("the CI workflow has the five jobs and the specified triggers", () => {
  expect(Object.keys(ci.jobs)).toEqual(checks);
  expect(Object.keys(ci.on)).toEqual(["pull_request", "push", "workflow_dispatch"]);
  expect(ci.on.push.branches).toEqual(["main"]);
  expect(ci.permissions).toEqual({ contents: "read" });
});

test.each(checks)("CI uses the pinned Node version and the shared script for %s", (check) => {
  const script = `bash scripts/check-${check}.sh`;
  const steps = ci.jobs[check].steps;
  expect(steps).toContainEqual({ name: expect.any(String), run: script });
  expect(steps).toContainEqual(expect.objectContaining({
    uses: expect.stringMatching(/^actions\/setup-node@/),
    with: expect.objectContaining({ "node-version-file": ".nvmrc" }),
  }));
});

test.each(["", "zizmor"])("precommit runs CI scripts in order and stops at %j", (failure) => {
  const scripts = checks.map((name) => [`scripts/check-${name}.sh`, `echo ${name}\n[ "$FAIL" != ${name} ]`]);
  const root = makeRepo({
    ...Object.fromEntries(scripts),
    "scripts/precommit.sh": read("scripts/precommit.sh"),
    "bin/npm": '#!/bin/sh\necho "$1"\n',
  });
  const result = runScript(join(root, "scripts/precommit.sh"), [], {
    PATH: `${join(root, "bin")}:${process.env.PATH}`, FAIL: failure,
  });
  const expected = failure ? checks.slice(0, checks.indexOf(failure) + 1) : checks;
  expect(result.output.split("\n").filter((line) => /^[a-z]+$/.test(line))).toEqual(["ci", ...expected]);
  expect(result.status).toBe(failure ? 1 : 0);
});

test("each third-party action has a full commit SHA and a version comment", () => {
  const files = gitFiles(".github/workflows/*.yml", "*/action.yml");
  const uses = files.flatMap((file) => read(file).split("\n")).filter((line) => /uses: (?!\.\/|\$\/)/.test(line));
  expect(uses.length).toBeGreaterThan(0);
  for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
});

// PS5: logic longer than about 10 lines is TypeScript. A shell or Python file only starts it or does what only that language can do.
const LONG_FILES: Record<string, string> = {
  "src/crap/python-units.py": "It needs the syntax tree of Python and Radon.",
  ...Object.fromEntries(["build-image", "loop-health", "loop-health-test", "podman-env", "start-loop", "stop-loop"]
    .map((name) => [`scripts/${name}.sh`, "It starts and monitors the loop on the host. The checks do not use it."])),
};

test("each shell and Python file outside the fixtures has at most 15 lines of code", () => {
  const codeLines = (file: string) => read(file).split("\n").filter((line) => !/^\s*(#|$)/.test(line)).length;
  const files = gitFiles("*.sh", "*.py").filter((file) => !file.startsWith("fixtures/") && !(file in LONG_FILES));
  expect(files.length).toBeGreaterThan(0);
  expect(files.filter((file) => codeLines(file) > 15)).toEqual([]);
});
