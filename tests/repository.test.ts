import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { requiredChecks } from "../scripts/protect-main.ts";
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

test("the required check is the job name when a job has a name", () => {
  const workflow = "jobs: { ci: { name: gate }, test: {} }";
  expect(requiredChecks(workflow, "gate test")).toEqual(["gate", "test"]);
  expect(() => requiredChecks(workflow, "ci")).toThrow("ci");
  expect(() => requiredChecks(workflow, "")).toThrow("PROTECT_CHECKS");
});

const fakeGh = `#!/usr/bin/env bash
echo "$*" >> "$GH_LOG"
case "$*" in
  *contents*) cat "$GH_WORKFLOW" ;;
  *PUT*) cat > "$GH_BODY" ;;
esac
`;

function protect(workflow: string, env: Record<string, string> = {}) {
  const root = makeRepo({ "bin/gh": fakeGh, "ci.yml": workflow, log: "", body: "" });
  const result = runScript("protect-main.sh", [], {
    PATH: `${join(root, "bin")}:${process.env.PATH}`,
    GH_LOG: join(root, "log"), GH_WORKFLOW: join(root, "ci.yml"), GH_BODY: join(root, "body"), ...env,
  });
  return { ...result, log: readFileSync(join(root, "log"), "utf8"), body: readFileSync(join(root, "body"), "utf8") };
}

test("protect-main sets the specified protection", () => {
  const result = protect(ciText);
  expect(result.status).toBe(0);
  expect(result.log).toContain("repos/tomiwu/actions/branches/main/protection");
  expect(JSON.parse(result.body)).toEqual({
    required_status_checks: { strict: true, contexts: checks },
    enforce_admins: true,
    required_pull_request_reviews: { required_approving_review_count: 0 },
    restrictions: null,
    allow_force_pushes: false,
    allow_deletions: false,
  });
});

test("protect-main takes the repository, the branch and the checks from the caller", () => {
  const result = protect("jobs:\n  gate:\n", {
    PROTECT_REPO: "owner/sample", PROTECT_BRANCH: "trunk", PROTECT_CHECKS: "gate",
  });
  expect(result.status).toBe(0);
  expect(result.log).toContain("repos/owner/sample/branches/trunk/protection");
  expect(JSON.parse(result.body).required_status_checks.contexts).toEqual(["gate"]);
});

test("protect-main changes nothing when a required job is not in the workflow", () => {
  const result = protect("jobs:\n  test:\n");
  expect(result.status).not.toBe(0);
  expect(result.output).toContain("actionlint");
  expect(result.log).not.toContain("PUT");
});

test.each([
  ["empty list", "jobs:\n  gate:\n", "   "],
  ["key outside jobs", "env:\n  gate:\njobs:\n  test:\n", "gate"],
  ["regular expression", "jobs:\n  gate:\n", "g.te"],
  ["different check name", "jobs:\n  gate:\n    name: other\n", "gate"],
])("protect-main does not write for %s", (_reason, workflow, checks) => {
  const result = protect(workflow, { PROTECT_CHECKS: checks });
  expect(result.status).not.toBe(0);
  expect(result.log).not.toContain("PUT");
});
