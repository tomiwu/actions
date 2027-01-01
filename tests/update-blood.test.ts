import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { beforeEach, expect, test, vi } from "vitest";
import { updateBlood, type UpdateOptions } from "../src/update-blood.ts";
import { makeRepo, runScript } from "./helpers.ts";

const sha = (digit: string) => digit.repeat(64);
const OLD_COMMIT = "a".repeat(40);
const sums = (version: string, x64: string, arm: string) =>
  `${sha(x64)}  blood-${version}-linux-x86_64.tar.gz\n${sha(arm)}  blood-${version}-linux-arm64.tar.gz\n`;

// The fake GitHub CLI reads the releases from files and writes each call to a log.
const GH = `#!/usr/bin/env bash
set -eu
args="$*"
echo "\${args%%$'\\n'*}" >> "$STATE/calls.log"
case "$1 $2" in
  "release view") cat "$STATE/latest" ;;
  "release download") cat "$STATE/sums-$3" ;;
  "pr list") cat "$STATE/pulls" ;;
  "workflow run") [[ -z \${DISPATCH_FAILS:-} ]] ;;
  "pr create") echo https://github.com/owner/project/pull/7 ;;
esac
`;
const MANIFEST = 'Package {\n    name: "a"\n    version: "0.0.30"\n    toolchain: "0.0.30"\n}\n';
const PINS = `ARG BLOOD_VERSION=0.0.30\nARG X64=${sha("1")}\nARG ARM=${sha("2")}\nOTHER=10.0.30 0.0.301 0.0.30.1\n`;
const INSTALL = `COMMIT=${OLD_COMMIT}\n`;

let root: string;
let state: string;
let newCommit: string;
const git = (directory: string, ...args: string[]) => execFileSync("git", ["-C", directory, ...args], { encoding: "utf8" }).trim();

beforeEach(() => {
  vi.unstubAllEnvs();
  const identity = ["-c", "user.name=a", "-c", "user.email=a@example.com"];
  state = makeRepo({
    "bin/gh": GH, latest: "v0.0.31\n", pulls: "[]", "calls.log": "",
    "sums-v0.0.30": sums("0.0.30", "1", "2"), "sums-v0.0.31": sums("0.0.31", "3", "4"),
  });
  const bloodwork = makeRepo({ a: "" });
  git(bloodwork, "add", ".");
  git(bloodwork, ...identity, "commit", "-qm", "a");
  newCommit = git(bloodwork, "rev-parse", "HEAD");
  root = makeRepo({ "package.blood": MANIFEST, Containerfile: PINS, "install.sh": INSTALL });
  git(root, "add", ".");
  git(root, ...identity, "commit", "-qm", "a");
  const origin = makeRepo({});
  git(origin, "config", "core.bare", "true");
  git(root, "remote", "add", "origin", origin);
  for (const [name, value] of Object.entries({
    PATH: `${state}/bin:${process.env.PATH}`, STATE: state, GH_TOKEN: "sample-token",
    GIT_CONFIG_COUNT: "1", GIT_CONFIG_KEY_0: `url.${bloodwork}.insteadOf`,
    GIT_CONFIG_VALUE_0: "https://github.com/gothammm/bloodwork",
  })) vi.stubEnv(name, value);
});

const calls = () => readFileSync(join(state, "calls.log"), "utf8").trim().split("\n");
const read = (branch: string, file: string) => git(root, "show", `origin/${branch}:${file}`);
const write = (files: Record<string, string>) => {
  for (const [name, text] of Object.entries(files)) execFileSync("tee", [join(root, name)], { input: text });
};

function update(options: Partial<UpdateOptions> = {}) {
  return updateBlood({
    directory: root, manifestFiles: "package.blood", pinFiles: "Containerfile", bloodworkFile: "install.sh",
    extraCommand: "", branchPrefix: "deps/blood-", base: "main", ciWorkflow: "ci.yml", dryRun: false, ...options,
  });
}

test("the update changes each pin, pushes a branch, starts CI and opens a pull request", () => {
  const branch = `deps/blood-0.0.31-bloodwork-${newCommit.slice(0, 7)}`;
  expect(update()).toContain("https://github.com/owner/project/pull/7");
  git(root, "fetch", "-q", "origin", `+refs/heads/*:refs/remotes/origin/*`);
  // The package version has the same number, but it is not a pin.
  expect(read(branch, "package.blood")).toBe(MANIFEST.replace('toolchain: "0.0.30"', 'toolchain: "0.0.31"').trim());
  expect(read(branch, "Containerfile")).toBe(
    `ARG BLOOD_VERSION=0.0.31\nARG X64=${sha("3")}\nARG ARM=${sha("4")}\nOTHER=10.0.30 0.0.301 0.0.30.1`);
  expect(read(branch, "install.sh")).toBe(`COMMIT=${newCommit}`);
  expect(git(root, "log", "-1", "--format=%an <%ae>", `origin/${branch}`))
    .toBe("github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>");
  expect(calls().slice(-2)).toEqual([
    `workflow run ci.yml --ref ${branch}`,
    expect.stringMatching(new RegExp(`^pr create --base main --head ${branch} --title Update pins: Blood 0\\.0\\.31`)),
  ]);
});

test("only the changed pin is in the branch name", () => {
  write({ "install.sh": `COMMIT=${newCommit}\n` });
  expect(update({ dryRun: true })).toContain("deps/blood-0.0.31 ");
  write({ "install.sh": INSTALL });
  execFileSync("tee", [join(state, "latest")], { input: "v0.0.30\n" });
  expect(update({ dryRun: true })).toContain(`deps/blood-0.0.30-bloodwork-${newCommit.slice(0, 7)} `);
});

test.each(["v0.0.30\n", "v0.0.9\n"])("the pins stay when the newest release is %j", (latest) => {
  execFileSync("tee", [join(state, "latest")], { input: latest });
  expect(update({ bloodworkFile: "" })).toBe("The pins are up to date.");
});

test("a dry run changes nothing", () => {
  expect(update({ dryRun: true })).toMatch(/^dry run: /);
  expect(git(root, "status", "--porcelain")).toBe("");
  expect(calls().join("\n")).not.toMatch(/workflow run|pr create/);
});

test.each([["OPEN", false], ["CLOSED", false], ["OPEN", true]])("a pull request with the state %s, from a fork: %s", (pullState, isCrossRepository) => {
  execFileSync("tee", [join(state, "pulls")], { input: JSON.stringify([{ number: 5, state: pullState, isCrossRepository }]) });
  // A person can close the pull request to refuse the update. A fork cannot stop the update.
  expect(update()).toContain(isCrossRepository ? "pull/7" : "#5");
});

test("a run after a failed CI start opens the pull request from the existing branch", () => {
  vi.stubEnv("DISPATCH_FAILS", "true");
  expect(() => update()).toThrow();
  expect(calls().join("\n")).not.toContain("pr create");
  vi.stubEnv("DISPATCH_FAILS", undefined);
  git(root, "switch", "-q", "-");
  expect(update()).toContain("pull/7");
});

test("an empty CI workflow starts no workflow", () => {
  update({ ciWorkflow: "" });
  expect(calls().join("\n")).not.toContain("workflow run");
});

test("the extra command changes files in the same commit, without the token", () => {
  write({ "install.sh": INSTALL });
  update({ extraCommand: 'echo "token=${GH_TOKEN:-none}" >> install.sh' });
  expect(git(root, "show", "HEAD:install.sh")).toContain("token=none");
});

test.each<[string, Partial<UpdateOptions>, Record<string, string>, string]>([
  ["a manifest without a pin", {}, { "package.blood": "Package {\n}\n" }, "package.blood"],
  ["a pin file without a pin", {}, { Containerfile: "FROM a\n" }, "Containerfile"],
  ["two bloodwork commits", {}, { "install.sh": `${OLD_COMMIT} ${"b".repeat(40)}` }, "install.sh"],
  ["no manifest file", { manifestFiles: " " }, {}, "manifest-files"],
  ["a failed extra command", { extraCommand: "false | cat" }, {}, "extra command"],
])("the update stops with %s", (_name, options, files, message) => {
  write(files);
  expect(() => update(options)).toThrow(message);
  expect(calls().join("\n")).not.toContain("pr create");
});

test("a pinned checksum must be in the new release", () => {
  execFileSync("tee", [join(state, "sums-v0.0.31")], { input: `${sha("3")}  blood-0.0.31-linux-x86_64.tar.gz\n` });
  expect(() => update()).toThrow("blood-0.0.31-linux-arm64.tar.gz");
});

test("an invalid release tag stops the update", () => {
  execFileSync("tee", [join(state, "latest")], { input: "nightly\n" });
  expect(() => update()).toThrow("nightly");
});

test("the script reads the options from the environment and hides the token", () => {
  const env = {
    PATH: process.env.PATH!, STATE: state, GH_TOKEN: "sample-token", DRY_RUN: "true",
    MANIFEST_FILES: "package.blood", PIN_FILES: "Containerfile", BLOODWORK_FILE: "", EXTRA_COMMAND: "",
    BRANCH_PREFIX: "deps/blood-", BASE_BRANCH: "main", CI_WORKFLOW: "ci.yml",
  };
  const pass = runScript("update-blood.sh", [], env, root);
  expect(pass).toMatchObject({ status: 0, output: expect.stringMatching(/^::notice::dry run: /) });
  const fail = runScript("update-blood.sh", [], { ...env, MANIFEST_FILES: "missing" }, root);
  expect(fail).toMatchObject({ status: 1, output: expect.stringMatching(/^::error::/) });
  expect(fail.output).not.toContain("sample-token");
  expect(existsSync(join(root, "missing"))).toBe(false);
});
