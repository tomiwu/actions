import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { updateBlood } from "../src/update-blood.ts";
import { makeRepo, repoRoot } from "./helpers.ts";

const sha = (digit: string) => digit.repeat(64);
const commit = (digit: string) => digit.repeat(40);
const MANIFEST = 'Package {\n    version: "0.0.30"\n    toolchain: "0.0.30"\n}\n';
const CONTAINER = `ARG BLOOD_VERSION=0.0.30\nARG BLOOD_SHA256_X86_64=${sha("a")}\nARG BLOOD_SHA256_ARM64=${sha("b")}\n`;
const INSTALL = `COMMIT=${commit("1")}\n`;

const release = (version: string, x86: string, arm: string) => JSON.stringify({
  tag_name: `v${version}`,
  assets: [
    { name: `blood-${version}-linux-x86_64.tar.gz`, digest: x86 && `sha256:${sha(x86)}` },
    { name: `blood-${version}-linux-arm64.tar.gz`, digest: `sha256:${sha(arm)}` },
  ],
});

interface State { latest?: string; bloodwork?: string; openPull?: boolean; branch?: string; newDigest?: string }

function prepare(files: Record<string, string>, state: State = {}, changes = {}) {
  const remote = makeRepo({});
  execFileSync("git", ["init", "-q", "--bare", remote]);
  const root = makeRepo(files);
  const git = (...args: string[]) => execFileSync("git", ["-C", root, ...args], { encoding: "utf8", stdio: "pipe" });
  git("-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "-q", "--allow-empty", "-m", "base");
  git("add", ".");
  git("-c", "user.name=a", "-c", "user.email=a@example.invalid", "commit", "-q", "--allow-empty", "-m", "files");
  if (state.branch) git("push", "-q", remote, `HEAD:refs/heads/${state.branch}`);
  const latest = state.latest ?? "0.0.31";
  const replies: Record<string, string> = {
    "repos/anomalyco/blood/releases/latest": release(latest, state.newDigest ?? "c", "d"),
    "repos/anomalyco/blood/releases/tags/v0.0.30": release("0.0.30", "a", "b"),
    "repos/gothammm/bloodwork/commits/HEAD": JSON.stringify({ sha: state.bloodwork ?? commit("2") }),
  };
  const calls: string[][] = [];
  const gh = (...args: string[]) => {
    if (args[0] === "api") return replies[args[1]!]!;
    calls.push(args);
    if (args[1] === "list") return state.openPull ? '[{"number":7}]' : "[]";
    return args[1] === "create" ? "https://github.com/owner/sample/pull/8\n" : "";
  };
  const options = {
    root, files: Object.keys(files).join(" "), remote, repository: "owner/sample", base: "main", runUrl: "https://run",
    branchPrefix: "deps/blood-", ciWorkflows: "ci.yml", bloodRepository: "anomalyco/blood",
    bloodworkRepository: "gothammm/bloodwork", dryRun: false, ...changes,
  };
  const pushed = (branch: string, file: string) => execFileSync("git", ["-C", remote, "show", `${branch}:${file}`], { encoding: "utf8" });
  const branches = () => execFileSync("git", ["-C", remote, "branch", "--format=%(refname:short)"], { encoding: "utf8" }).trim();
  return { root, calls, pushed, branches, start: () => updateBlood(options, gh) };
}

const all = { "package.blood": MANIFEST, Containerfile: CONTAINER, "install.sh": INSTALL };
const BRANCH = "deps/blood-0.0.31-bloodwork-2222222";

test("a new release changes each pin, opens a pull request and starts CI on the branch", () => {
  const { calls, pushed, start } = prepare(all, {}, { ciWorkflows: "ci.yml  gate.yml" });
  expect(start()).toContain("https://github.com/owner/sample/pull/8");
  expect(pushed(BRANCH, "package.blood")).toBe('Package {\n    version: "0.0.30"\n    toolchain: "0.0.31"\n}\n');
  expect(pushed(BRANCH, "Containerfile"))
    .toBe(`ARG BLOOD_VERSION=0.0.31\nARG BLOOD_SHA256_X86_64=${sha("c")}\nARG BLOOD_SHA256_ARM64=${sha("d")}\n`);
  expect(pushed(BRANCH, "install.sh")).toBe(`COMMIT=${commit("2")}\n`);
  const title = "Update pins: Blood 0.0.31, bloodwork 2222222";
  expect(calls).toEqual([
    ["pr", "list", "--repo", "owner/sample", "--head", BRANCH, "--state", "open", "--json", "number"],
    ["pr", "create", "--repo", "owner/sample", "--base", "main", "--head", BRANCH, "--title", title,
      "--body", expect.stringContaining("https://run")],
    ["workflow", "run", "ci.yml", "--repo", "owner/sample", "--ref", BRANCH],
    ["workflow", "run", "gate.yml", "--repo", "owner/sample", "--ref", BRANCH],
  ]);
});

test.each([
  ["setup-blood@v0.0.30", "setup-blood@v0.0.31"],
  ['blood-version: "0.0.30"', 'blood-version: "0.0.31"'],
  ["- Blood 0.0.30", "- Blood 0.0.31"],
  ["Blood 0.0.30.", "Blood 0.0.31."],
  ["Blood 0.0.301", "Blood 0.0.301"],
  ["Blood 0.0.29", "Blood 0.0.29"],
  ["Python 0.0.30", "Python 0.0.30"],
])("the text %j becomes %j", (before, after) => {
  const { pushed, start } = prepare({ "package.blood": MANIFEST, "notes.md": `${before}\n` });
  start();
  expect(pushed("deps/blood-0.0.31", "notes.md")).toBe(`${after}\n`);
});

test("the checksum of a different tool does not change", () => {
  const line = `ARG BLOOD_SO_MCP_SHA256=${sha("9")}\n`;
  const { pushed, start } = prepare({ "package.blood": MANIFEST, Containerfile: `${CONTAINER}${line}` });
  start();
  expect(pushed("deps/blood-0.0.31", "Containerfile")).toMatch(new RegExp(`BLOOD_SHA256_ARM64=${sha("d")}\n${line}$`));
});

test("the title does not name bloodwork when its commit does not change", () => {
  const { start } = prepare(all, { bloodwork: commit("1") }, { dryRun: true });
  expect(start()).toBe("dry run: Update pins: Blood 0.0.31");
});

test("only bloodwork changes when Blood is up to date", () => {
  const { pushed, start } = prepare(all, { latest: "0.0.30" });
  start();
  const branch = "deps/blood-0.0.30-bloodwork-2222222";
  expect(pushed(branch, "package.blood")).toBe(MANIFEST);
  expect(pushed(branch, "install.sh")).toBe(`COMMIT=${commit("2")}\n`);
});

test.each(["0.0.30", "0.0.9"])("the release %s with the same bloodwork commit changes nothing", (latest) => {
  const { calls, branches, start } = prepare(all, { latest, bloodwork: commit("1") });
  expect(start()).toBe("The pins are up to date.");
  expect([calls, branches()]).toEqual([[], ""]);
});

test("version numbers are compared as numbers", () => {
  const { start, branches } = prepare({ "package.blood": MANIFEST }, { latest: "0.0.100" });
  start();
  expect(branches()).toBe("deps/blood-0.0.100");
});

test("an open pull request stops the update", () => {
  const { calls, start } = prepare(all, { openPull: true, branch: BRANCH });
  expect(start()).toContain("#7");
  expect(calls).toHaveLength(1);
});

test("a branch without a pull request gets a pull request and CI, and the branch does not change", () => {
  const { calls, pushed, start } = prepare(all, { branch: BRANCH });
  start();
  expect(pushed(BRANCH, "package.blood")).toBe(MANIFEST);
  expect(calls.map((call) => call.slice(0, 2).join(" "))).toEqual(["pr list", "pr create", "workflow run"]);
});

test("a dry run shows the change and writes nothing", () => {
  const { root, calls, branches, start } = prepare(all, {}, { dryRun: true });
  expect(start()).toBe("dry run: Update pins: Blood 0.0.31, bloodwork 2222222");
  expect(readFileSync(join(root, "package.blood"), "utf8")).toBe(MANIFEST);
  expect([calls, branches()]).toEqual([[], ""]);
});

test.each<[string, Record<string, string>, State, object, string]>([
  ["no files", {}, {}, {}, "update-files"],
  ["a missing file", { "package.blood": MANIFEST }, {}, { files: "package.blood other" }, "other"],
  ["no Blood pin", { "package.blood": "Package {}\n" }, {}, {}, "no Blood pin"],
  ["an old pin in a second file", { a: MANIFEST, b: 'toolchain: "0.0.29"\n' }, {}, {}, "0.0.29"],
  ["a release with a different tag", { a: MANIFEST }, { latest: "1.0.0-rc1" }, {}, "1.0.0-rc1"],
  ["a bad bloodwork commit", all, { bloodwork: "main" }, {}, "bloodwork"],
  ["no checksum for the new release", all, { newDigest: "" }, {}, "checksum"],
  ["an unknown checksum", { ...all, Containerfile: CONTAINER.replace(sha("a"), sha("e")) }, {}, {}, "checksum"],
])("%s is an error, and nothing is pushed", (_, files, state, changes, message) => {
  const { branches, start } = prepare(files, state, changes);
  expect(start).toThrow(message);
  expect(branches()).toBe("");
});

test("the workflow passes all inputs to the action, and has the specified permissions", () => {
  const load = (path: string) => parse(readFileSync(join(repoRoot, path), "utf8"));
  const workflow = load(".github/workflows/update-blood.yml");
  const action = load("blood/update/action.yml");
  const { inputs } = workflow.on.workflow_call;
  const { update } = workflow.jobs;
  const { with: passed } = update.steps.find((step: any) => step.uses === "$/blood/update");
  for (const [name, { default: value }] of Object.entries<any>(action.inputs)) {
    expect([name, passed[name]]).toEqual([name, `\${{ inputs.${name} }}`]);
    expect([name, String(inputs[name].default)]).toEqual([name, value]);
  }
  expect(Object.keys(inputs)).toEqual([...Object.keys(action.inputs), "runs-on", "timeout-minutes"]);
  expect(update.permissions).toEqual({ actions: "write", contents: "write", "pull-requests": "write" });
  expect(workflow.permissions).toEqual({});
  const caller = load(".github/workflows/selftest-update-blood.yml").jobs["dry-run"];
  expect(caller).toMatchObject({ uses: "./.github/workflows/update-blood.yml", with: { "dry-run": true } });
});
