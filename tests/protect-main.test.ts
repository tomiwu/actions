import { readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { checkJobs, protectMain } from "../scripts/protect-main.ts";
import { makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const ciText = readFileSync(join(repoRoot, ".github/workflows/ci.yml"), "utf8");
const protection = (...contexts: string[]) => ({
  required_status_checks: { strict: true, contexts },
  enforce_admins: true,
  required_pull_request_reviews: { required_approving_review_count: 0 },
  restrictions: null,
  allow_force_pushes: false,
  allow_deletions: false,
});

interface Fake {
  workflow?: string;
  current?: string;
  existing?: object;
  fail?: { on: string; stderr: string };
}

function protect(args: string[], { workflow = "jobs: { gate: }", current = "owner/sample", existing, fail }: Fake = {}) {
  const calls: string[] = [];
  const bodies: unknown[] = [];
  const text = protectMain(args, (ghArgs, input) => {
    const call = ghArgs.join(" ");
    calls.push(call);
    if (fail && call.includes(fail.on)) {
      throw Object.assign(new Error(`Command failed: gh ${call}\n${fail.stderr}`), { stderr: fail.stderr });
    }
    if (input) bodies.push(JSON.parse(input));
    if (call.startsWith("repo view")) return `${current}\n`;
    if (call.includes("/contents/")) return workflow;
    return JSON.stringify({ protection: { required_status_checks: existing } });
  });
  return { text, calls, bodies };
}

test("no arguments protect main of the current repository with the check gate", () => {
  const { text, calls, bodies } = protect([]);
  expect(calls).toEqual([
    "repo view --json nameWithOwner --jq .nameWithOwner",
    "api repos/owner/sample/contents/.github/workflows/ci.yml?ref=main -H Accept: application/vnd.github.raw",
    "api --method PUT repos/owner/sample/branches/main/protection --input -",
    "api --method PATCH repos/owner/sample -F allow_auto_merge=true",
  ]);
  expect(bodies).toEqual([protection("gate")]);
  expect(text).toContain("owner/sample");
});

test.each(["tomiwu/actions", "Tomiwu/Actions"])("no arguments require all CI jobs of %s", (current) => {
  const { bodies } = protect([], { workflow: ciText, current });
  expect(bodies).toEqual([protection(...Object.keys(parse(ciText).jobs))]);
});

test("the caller sets the repository, the branch, the workflow and the checks", () => {
  const { calls, bodies } = protect(
    ["--repo", "owner/other", "--branch", "release/1", "--workflow", "a.yml", "--checks", "lint, unit test,lint"],
    { workflow: "jobs: { lint: , test: { name: unit test } }" },
  );
  expect(calls).toEqual([
    "api repos/owner/other/contents/a.yml?ref=release%2F1 -H Accept: application/vnd.github.raw",
    "api --method PUT repos/owner/other/branches/release%2F1/protection --input -",
    "api --method PATCH repos/owner/other -F allow_auto_merge=true",
  ]);
  expect(bodies).toEqual([protection("lint", "unit test")]);
});

test("an empty workflow option permits a check that is not a job of one workflow", () => {
  const { calls, bodies } = protect(["--workflow", "", "--checks", "ci / test"]);
  expect(calls.join("\n")).not.toContain("/contents/");
  expect(bodies).toEqual([protection("ci / test")]);
});

test("keep-existing adds the given checks to the checks that are already set", () => {
  const { bodies } = protect(["--keep-existing"], { existing: { contexts: ["old"] } });
  expect(bodies).toEqual([protection("old", "gate")]);
});

test("keep-existing keeps the source of each check and adds only new names", () => {
  const existing = {
    contexts: ["old", "gate"],
    checks: [{ context: "old", app_id: null }, { context: "gate", app_id: 42 }],
  };
  const { bodies } = protect(["--keep-existing", "--checks", "gate,lint", "--workflow", ""], { existing });
  expect(bodies).toEqual([{
    ...protection(),
    required_status_checks: {
      strict: true,
      checks: [{ context: "old", app_id: -1 }, { context: "gate", app_id: 42 }, { context: "lint" }],
    },
  }]);
});

test("the existing checks are replaced without keep-existing", () => {
  expect(protect([], { existing: { contexts: ["old"] } }).bodies).toEqual([protection("gate")]);
});

test("keep-existing accepts a branch with no protection", () => {
  const text = (reply: object) => protectMain(["--repo", "a/b", "--workflow", "", "--keep-existing"], () => JSON.stringify(reply));
  expect(text({})).toContain("gate");
  expect(text({ protection: { enabled: false } })).toContain("gate");
});

test("keep-existing changes nothing when it cannot read the existing checks", () => {
  const fail = { on: "api repos/owner/sample/branches/main", stderr: "gh: Branch not found (HTTP 404)" };
  expect(() => protect(["--keep-existing"], { fail })).toThrow("Branch not found");
});

test.each([
  ["repository", "repo view"],
  ["workflow", "/contents/"],
  ["existing checks", "/branches/main"],
  ["protection", "--method PUT"],
  ["auto-merge", "--method PATCH"],
])("HTTP 403 for the %s gives the missing scope and the reply of GitHub", (_name, on) => {
  const fail = { on, stderr: "gh: Resource not accessible by personal access token (HTTP 403)" };
  const run = () => protect(["--keep-existing"], { fail });
  expect(run).toThrow(/Missing scope: "Administration".*"repo"/);
  expect(run).toThrow("Resource not accessible");
});

test("a different API error does not give a missing scope", () => {
  const run = () => protect([], { fail: { on: "PUT", stderr: "gh: Server Error (HTTP 500)" } });
  expect(run).toThrow("HTTP 500");
  expect(run).not.toThrow("Missing scope");
});

test("the script removes a token from a GitHub error even if it is not in the environment", () => {
  const token = ["github", "pat", "a".repeat(32)].join("_");
  const fail = { on: "PUT", stderr: `gh: Access denied for ${token} (HTTP 403)` };
  expect(() => protect([], { fail })).toThrow("Access denied for [REDACTED] (HTTP 403)");
});

test.each([
  [["--checks", " , "], "--checks"],
  [["--repo", "sample"], "--repo"],
  [["--repo", "a/b?c"], "--repo"],
  [["--repo", "owner/.."], "--repo"],
  [["--branch", ""], "--branch"],
  [["--branch", ".."], "--branch"],
  [["--check", "gate"], "--check"],
  [["--checks"], "--checks"],
  [["gate"], "gate"],
])("the arguments %j are an error", (args, message) => {
  expect(() => protect(args)).toThrow(message);
});

test("a workflow that gh cannot read is an error with the name of the option", () => {
  const run = () => protect([], { fail: { on: "/contents/", stderr: "gh: Not Found (HTTP 404)" } });
  expect(run).toThrow(/ci\.yml.*--workflow.*Not Found/);
});

test("the workflow path cannot change the query for the branch", () => {
  const { calls } = protect(["--workflow", ".github/workflows/build#1.yml"]);
  expect(calls[1]).toContain("/contents/.github/workflows/build%231.yml?ref=main");
});

test.each([
  ["a job that does not exist", "jobs: { test: }"],
  ["a key outside jobs", "env: { gate: }\njobs: { test: }"],
  ["a job with a different name", "jobs: { gate: { name: other } }"],
  ["a workflow without jobs", "on: push"],
])("the check is refused for %s", (_reason, workflow) => {
  expect(() => checkJobs(workflow, ["gate"])).toThrow("gate");
});

const fakeGh = `#!/usr/bin/env bash
echo "$*" >> "$GH_LOG"
case "$*" in
  "repo view"*) git rev-parse --git-dir > /dev/null && echo "\${GH_REPO:-owner/sample}" ;;
  *contents*) echo "jobs: { gate: }" ;;
  *PUT*) cat > "$GH_BODY"; [[ -z "$GH_DENY" ]] || { echo "gh: Access denied (HTTP 403) $GH_TOKEN" >&2; exit 1; } ;;
esac
`;

function runProtect(args: string[], { checkout = true, deny = "", remote = "", repo = "" } = {}) {
  const root = makeRepo({ "bin/gh": fakeGh, log: "", body: "" });
  if (!checkout) rmSync(join(root, ".git"), { recursive: true });
  if (remote) expect(run("git", ["remote", "add", "origin", remote], {}, root).status).toBe(0);
  const result = runScript("protect-main.sh", args, {
    PATH: `${join(root, "bin")}:${process.env.PATH}`, GH_LOG: join(root, "log"), GH_BODY: join(root, "body"),
    GH_DENY: deny, GH_REPO: repo, GH_TOKEN: "fake-token-value",
  }, root);
  expect(result.output.includes("fake-token-value"), "Token in the script output").toBe(false);
  return { ...result, log: readFileSync(join(root, "log"), "utf8"), body: readFileSync(join(root, "body"), "utf8") };
}

test.each([[[]], [["--keep-existing"]]])("a dry run with the options %j gives the JSON with no call", (options) => {
  const { text, calls } = protect(["--repo", "tomiwu/example", "--dry-run", ...options]);
  expect(JSON.parse(text)).toEqual(protection("gate"));
  expect(calls).toEqual([]);
});

test("without --repo and a repository the error tells the caller to set --repo", () => {
  const fail = { on: "repo view", stderr: "fatal: not a git repository" };
  expect(() => protect([], { fail })).toThrow(/Set --repo owner\/name.*not a git repository/);
});

test("a dry run prints only the JSON and does not call gh", () => {
  const result = runProtect(["--repo", "tomiwu/example", "--checks", "gate", "--dry-run"]);
  expect(result.status, result.output).toBe(0);
  expect(JSON.parse(result.output)).toEqual(protection("gate"));
  expect(result.log).toBe("");
});

test("a dry run with keep-existing tells that the existing checks are not in the JSON", () => {
  const result = runProtect(["--repo", "tomiwu/example", "--dry-run", "--keep-existing"]);
  expect(result.status).toBe(0);
  expect(result.output).toContain("existing checks");
  expect(result.log).toBe("");
});

test.each(["https://github.com/tomiwu/actions.git", "git@github.com:tomiwu/actions"])(
  "a dry run uses the local remote %s without a GitHub request", (remote) => {
    const result = runProtect(["--dry-run"], { remote });
    expect(result.log).toBe("");
    expect(result.status).toBe(0);
    expect(JSON.parse(result.output)).toEqual(protection(...Object.keys(parse(ciText).jobs)));
  },
);

test("the script protects the checkout even when GH_REPO names a different repository", () => {
  const result = runProtect([], { repo: "owner/other" });
  expect(result.status, result.output).toBe(0);
  expect(result.log).toContain("repos/owner/sample/branches/main/protection");
  expect(JSON.parse(result.body)).toEqual(protection("gate"));
});

test("the script stops on HTTP 403", () => {
  const result = runProtect([], { deny: "yes" });
  expect(result.status).toBe(1);
  expect(result.log).not.toContain("PATCH");
  expect(result.output).toContain("Missing scope");
});

test("the script fails with a clear message when there is no --repo and no git checkout", () => {
  const result = runProtect(["--dry-run"], { checkout: false });
  expect(result.status).toBe(1);
  expect(result.output).toContain("Set --repo owner/name");
  expect(result.output).toContain("not a git repository");
});
