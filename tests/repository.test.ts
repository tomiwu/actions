import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const checks = ["actionlint", "zizmor", "shellcheck", "test", "crap"];
const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const ciText = read(".github/workflows/ci.yml");
const ci = parse(ciText);

test("the CI workflow has the five jobs and the specified triggers", () => {
  expect(Object.keys(ci.jobs)).toEqual(checks);
  expect(Object.keys(ci.on)).toEqual(["pull_request", "push", "workflow_dispatch"]);
  expect(ci.permissions).toEqual({ contents: "read" });
});

test.each(checks)("CI and precommit run the same script for %s", (check) => {
  const script = `bash scripts/check-${check}.sh`;
  const runs = ci.jobs[check].steps.map((step: { run?: string }) => step.run);
  expect(runs).toContain(script);
  expect(read("scripts/precommit.sh")).toContain(script);
});

test("each third-party action has a full commit SHA and a version comment", () => {
  const uses = ciText.split("\n").filter((line) => /uses: (?!\.\/)/.test(line));
  expect(uses.length).toBeGreaterThan(0);
  for (const line of uses) expect(line).toMatch(/@[0-9a-f]{40} # v\d+\.\d+\.\d+$/);
});

// A fake gh: it prints the CI workflow for a read and stores the body of a write.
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
