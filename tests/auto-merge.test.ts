import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { autoMerge, decide } from "../src/auto-merge.ts";
import { makeRepo, repoRoot, run } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const options = { majorLabel: "dependencies: major", extraBranchPrefixes: "", mergeMethod: "squash", updateType: "" };
const dependabot = { author: "dependabot[bot]", branch: "dependabot/npm_and_yarn/vitest-5.1.3" };
const customBranch = { ...dependabot, branch: "pins/tool" };
const person = { author: "sample-user", branch: "deps/tool-1.2.3" };
const patch = "version-update:semver-patch";
const minor = "version-update:semver-minor";
const major = "version-update:semver-major";

function makeEvent({ author = "", branch = "", repo = "owner/sample" as string | null, enabledBy = "" }) {
  return {
    repository: { full_name: "owner/sample" },
    pull_request: {
      number: 7,
      user: { login: author },
      head: { ref: branch, sha: "abc123", repo: repo === null ? null : { full_name: repo } },
      base: { ref: "release/1.x" },
      auto_merge: enabledBy ? { enabled_by: { login: enabledBy } } : null,
    },
  };
}

test.each([
  ["patch", dependabot, { updateType: patch }, "merge"],
  ["minor", dependabot, { updateType: minor }, "merge"],
  ["major", dependabot, { updateType: major }, "label"],
  ["unknown update type", dependabot, { updateType: "" }, "reject"],
  ["unknown update type with an extra prefix", dependabot, { extraBranchPrefixes: "dependabot/" }, "reject"],
  ["major with an extra prefix", dependabot, { updateType: major, extraBranchPrefixes: "dependabot/" }, "label"],
  ["major on a custom branch", customBranch, { updateType: major, extraBranchPrefixes: "pins/" }, "label"],
  ["missing metadata on a custom branch", customBranch, { extraBranchPrefixes: "pins/" }, "reject"],
  ["unknown Dependabot branch", customBranch, { updateType: patch }, "reject"],
  ["incomplete metadata", dependabot, { updateType: "patch" }, "reject"],
  ["Dependabot branch with a different separator", { ...dependabot, branch: "dependabot-npm-a-1.0.1" }, { updateType: patch }, "merge"],
  ["Dependabot branch of a person", { ...person, branch: dependabot.branch }, { updateType: patch }, "reject"],
  ["fork", { ...dependabot, repo: "other/sample" }, { updateType: patch }, "reject"],
  ["fork with an extra prefix", { ...person, repo: "other/sample" }, { extraBranchPrefixes: "deps/" }, "reject"],
  ["deleted fork", { ...person, repo: null }, { extraBranchPrefixes: "deps/" }, "reject"],
  ["unknown branch", person, {}, "reject"],
  ["unknown branch with extra prefixes", person, { extraBranchPrefixes: "pins/ tool/" }, "reject"],
  ["prefix in the middle of a branch", { ...person, branch: "x/deps/tool" }, { extraBranchPrefixes: "deps/" }, "reject"],
  ["extra prefix", person, { extraBranchPrefixes: " pins/\n deps/tool- " }, "merge"],
])("%s", (_name, pullRequest, changes, action) => {
  expect(decide(makeEvent(pullRequest), { ...options, ...changes }).action).toBe(action);
});

const protectedBranch = { protection: { enabled: true, required_status_checks: { contexts: ["gate"] } } };
const openBranch = { protection: { enabled: false, required_status_checks: { contexts: [] } } };
const checkRule = { type: "required_status_checks", parameters: { required_status_checks: [{ context: "gate" }] } };

function fakeGh(branch: unknown = protectedBranch, pages: unknown[][] = [[]]) {
  const reads: string[][] = [];
  const writes: string[][] = [];
  const gh = (...args: string[]) => {
    if (args[0] !== "api" || args.includes("--method")) {
      writes.push(args);
      return "";
    }
    reads.push(args);
    if (!args[1]!.includes("/rules/")) return JSON.stringify(branch);
    return JSON.stringify(args.includes("--slurp") ? pages : pages[0]);
  };
  return { gh, reads, writes };
}

const mergeCommand = ["pr", "merge", "7", "--repo", "owner/sample", "--auto", "--squash", "--match-head-commit", "abc123"];
const labelCommand = [
  "api", "--method", "POST", "repos/owner/sample/issues/7/labels", "-f", "labels[]=dependencies: major",
];

test("a minor update enables squash auto-merge after the check of the branch protection", () => {
  const { gh, reads, writes } = fakeGh();
  expect(autoMerge(makeEvent(dependabot), { ...options, updateType: minor }, gh)).toMatch(/^merge: /);
  expect(reads).toEqual([["api", "repos/owner/sample/branches/release%2F1.x"]]);
  expect(writes).toEqual([mergeCommand]);
});

test("the caller selects the merge method", () => {
  const { gh, writes } = fakeGh();
  autoMerge(makeEvent(dependabot), { ...options, updateType: patch, mergeMethod: "rebase" }, gh);
  expect(writes[0]).toContain("--rebase");
  expect(() => autoMerge(makeEvent(dependabot), { ...options, mergeMethod: "admin" }, gh)).toThrow("admin");
});

test("a ruleset on a later page can supply the required checks", () => {
  const { gh, reads, writes } = fakeGh(openBranch, [[{ type: "deletion" }], [checkRule]]);
  autoMerge(makeEvent(dependabot), { ...options, updateType: patch }, gh);
  expect(reads.at(-1)).toEqual(["api", "repos/owner/sample/rules/branches/release%2F1.x", "--paginate", "--slurp"]);
  expect(writes).toEqual([mergeCommand]);
});

test.each([
  ["no protection", {}, []],
  ["disabled protection", { protection: { ...protectedBranch.protection, enabled: false } }, []],
  ["disabled checks", { protection: { enabled: true, required_status_checks: { enforcement_level: "off", contexts: ["gate"] } } }, []],
  ["no check rule", openBranch, [{ type: "deletion" }]],
  ["empty check rule", openBranch, [{ type: "required_status_checks", parameters: { required_status_checks: [] } }]],
])("no merge with %s", (_name, branch, rules) => {
  const { gh, writes } = fakeGh(branch, [rules]);
  expect(() => autoMerge(makeEvent(dependabot), { ...options, updateType: patch }, gh)).toThrow("release/1.x");
  expect(writes).toEqual([]);
});

test.each([
  ["", [labelCommand]],
  ["sample-user", [labelCommand]],
  ["github-actions[bot]", [["pr", "merge", "7", "--repo", "owner/sample", "--disable-auto"], labelCommand]],
])("a major update gets the label and does not merge, auto-merge enabled by %j", (enabledBy, commands) => {
  const { gh, writes } = fakeGh();
  expect(autoMerge(makeEvent({ ...dependabot, enabledBy }), { ...options, updateType: major }, gh)).toMatch(/^label: /);
  expect(writes).toEqual(commands);
});

test("a rejected pull request changes nothing", () => {
  const { gh, reads, writes } = fakeGh();
  expect(autoMerge(makeEvent(person), options, gh)).toMatch(/^reject: .*deps\/tool-1\.2\.3/);
  expect([...reads, ...writes]).toEqual([]);
});

test("an event without a pull request is an error", () => {
  const event = { repository: { full_name: "owner/sample" } };
  expect(() => autoMerge(event, options, fakeGh().gh)).toThrow("pull_request");
});

function runMain(event: unknown, env: Record<string, string>) {
  const gh = `#!/bin/sh\necho "$*" >> "$LOG"\ncat "$REPLY"\n`;
  const root = makeRepo({ gh, log: "", "event.json": JSON.stringify(event), "reply.json": JSON.stringify(protectedBranch) });
  const result = run("node", [join(repoRoot, "src/auto-merge.ts")], {
    PATH: `${root}:${process.env.PATH}`, LOG: join(root, "log"), REPLY: join(root, "reply.json"),
    GITHUB_EVENT_PATH: join(root, "event.json"),
    MAJOR_LABEL: "major", EXTRA_BRANCH_PREFIXES: "", MERGE_METHOD: "squash", UPDATE_TYPE: "", ...env,
  });
  return { ...result, log: readFileSync(join(root, "log"), "utf8").trim().split("\n") };
}

test("the script runs outside Actions with the values of the environment", () => {
  const merged = runMain(makeEvent(dependabot), { UPDATE_TYPE: patch });
  expect(merged).toMatchObject({ status: 0, output: expect.stringContaining("merge: ") });
  expect(merged.log.at(-1)).toBe(mergeCommand.join(" "));
  const labelled = runMain(makeEvent(dependabot), { UPDATE_TYPE: major });
  expect(labelled.log).toEqual(["api --method POST repos/owner/sample/issues/7/labels -f labels[]=major"]);
  expect(runMain(makeEvent(person), { EXTRA_BRANCH_PREFIXES: "deps/" }).log.at(-1)).toBe(mergeCommand.join(" "));
  expect(runMain({}, {})).toMatchObject({ status: 1, output: expect.stringContaining("::error::"), log: [""] });
});

const workflow = parse(read(".github/workflows/dependabot-auto-merge.yml"));
const action = parse(read("dependabot/auto-merge/action.yml"));
const permissions = { contents: "write", "pull-requests": "write" };

test("the workflow has the specified inputs and permissions, and passes the inputs to the action", () => {
  const { inputs } = workflow.on.workflow_call;
  const defaults = Object.fromEntries(Object.entries<any>(inputs).map(([name, input]) => [name, input.default]));
  const shared = { "major-label": "dependencies: major", "extra-branch-prefixes": "", "merge-method": "squash" };
  expect(defaults).toEqual({ ...shared, "runs-on": "ubuntu-24.04", "timeout-minutes": 10 });
  expect(workflow.permissions).toEqual({});
  const job = workflow.jobs["auto-merge"];
  expect(job.permissions).toEqual(permissions);
  expect(job.steps[0].uses).toBe("$/dependabot/auto-merge");
  expect(job.steps[0].with).toEqual(
    Object.fromEntries(Object.keys(shared).map((name) => [name, `\${{ inputs.${name} }}`])),
  );
  for (const [name, value] of Object.entries(shared)) expect(action.inputs[name].default).toBe(value);
});

test("the action reads metadata only for Dependabot in the same repository", () => {
  const [metadata, , main] = action.runs.steps;
  expect(metadata.uses).toMatch(/^dependabot\/fetch-metadata@[0-9a-f]{40}$/);
  expect(metadata.if).toBe(
    "github.event.pull_request.user.login == 'dependabot[bot]' && github.event.pull_request.head.repo.full_name == github.repository",
  );
  expect(main.env).toEqual({
    GH_TOKEN: "${{ github.token }}",
    UPDATE_TYPE: "${{ steps.metadata.outputs.update-type }}",
    MAJOR_LABEL: "${{ inputs.major-label }}",
    EXTRA_BRANCH_PREFIXES: "${{ inputs.extra-branch-prefixes }}",
    MERGE_METHOD: "${{ inputs.merge-method }}",
  });
});

const selfTest = parse(read(".github/workflows/selftest-dependabot-auto-merge.yml"));
const sample = parse(/```yaml\n([\s\S]*?)```/.exec(read("docs/dependabot-auto-merge.md"))![1]!);

test("the self-test cannot select a branch for auto-merge", () => {
  const { reject } = selfTest.jobs;
  expect(reject.if).toBe("github.event.pull_request.user.login != 'dependabot[bot]'");
  expect(reject.with?.["extra-branch-prefixes"] ?? "").toBe("");
});

test.each([
  ["the sample caller", sample],
  ["the self-test", selfTest],
])("%s uses a safe trigger, the permissions and known inputs", (_name, caller) => {
  expect(Object.keys(caller.on)).toEqual(["pull_request"]);
  const [job] = Object.values<any>(caller.jobs);
  expect(job.uses).toContain("/.github/workflows/dependabot-auto-merge.yml");
  expect(job.permissions).toEqual(permissions);
  const known = Object.keys(workflow.on.workflow_call.inputs);
  for (const name of Object.keys(job.with ?? {})) expect(known).toContain(name);
});
