import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { missingTargets } from "../src/self-repository.ts";
import { makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const readme = read("README.md");
const guide = read("docs/release.md");

test("each reusable workflow and composite action in the README exists", () => {
  expect(missingTargets(readme)).toEqual([]);
});

test.each([
  ["typescript-ci.yml", ".github/workflows/none-ci.yml"],
  ["typescript/setup", "none/setup"],
])("the check fails when the README names %s with an incorrect name", (name, path) => {
  const changed = readme.replaceAll(name, path.replace(".github/workflows/", ""));
  expect(changed).not.toBe(readme);
  expect(missingTargets(changed)).toEqual([path]);
});

test.each([
  ["`tomiwu/actions/.github/workflows/none.yml@v1`", [".github/workflows/none.yml"]],
  ["[none](.github/workflows/none.yaml)", [".github/workflows/none.yaml"]],
  ["Use tomiwu/actions/none/crap.", ["none/crap"]],
  ["`tomiwu/actions/scripts@v1`", ["scripts"]],
  ["`tomiwu/actions/release@v1` and `.github/workflows/release.yml`", []],
  ["https://github.com/tomiwu/actions/releases and `tomiwu/actions@v1`", []],
  ["Files in `.github/workflows/` and `./.github/workflows/...`", []],
])("the text %j has the missing targets %j", (text, missing) => {
  expect(missingTargets(text)).toEqual(missing);
});

const workflow = parse(read(".github/workflows/publish-release.yml"));
const patterns: string[] = workflow.on.push.tags;

test("only a tag push starts the workflow, and each tag pattern is also a regular expression", () => {
  expect(Object.keys(workflow.on)).toEqual(["push"]);
  expect(Object.keys(workflow.on.push)).toEqual(["tags"]);
  // In a filter pattern of GitHub, only the period has a different meaning than in a regular expression.
  for (const pattern of patterns) expect(pattern).toMatch(/^[v0-9[\]+.-]+$/);
});

test.each([
  ["v1.0.0", true], ["v10.20.30", true],
  ["v1", false], ["v2", false], ["v1.0", false], ["v1.0.0-rc.1", false], ["1.0.0", false], ["v1x0x0", false],
])("the tag %s starts the workflow: %s", (tag, starts) => {
  expect(patterns.some((pattern) => new RegExp(`^${pattern.replaceAll(".", "\\.")}$`).test(tag))).toBe(starts);
});

test("the workflow only creates a release with generated notes", () => {
  expect(workflow.permissions).toEqual({});
  expect(Object.keys(workflow.jobs)).toEqual(["publish"]);
  const { permissions, steps } = workflow.jobs.publish;
  expect(permissions).toEqual({ contents: "write" });
  expect(steps).toHaveLength(1);
  const root = makeRepo({ "bin/gh": '#!/bin/sh\necho "$*"\n' });
  const result = run("bash", ["-eo", "pipefail", "-c", steps[0].run], {
    PATH: `${join(root, "bin")}:${process.env.PATH}`, GITHUB_REF_NAME: "v1.2.3", GITHUB_REPOSITORY: "owner/sample",
  });
  expect(result).toEqual({
    status: 0, output: "release create v1.2.3 --repo owner/sample --verify-tag --generate-notes\n",
  });
});

test("the guide has the steps of the process", () => {
  const titles = Array.from(guide.matchAll(/^### (.+)$/gm), ([, title]) => title);
  expect(titles).toEqual(["Release vX.Y.Z", "Move v1", "Move v1 back after a failure", "When to make v2"]);
});

const blocks = Array.from(guide.matchAll(/```bash\n([\s\S]*?)```/g), ([, code]) => code!.replace(/^ {3}/gm, ""));
const command = (text: string) => blocks.find((code) => code.includes(text))!;

const gitIdentity = {
  GIT_AUTHOR_NAME: "Sample", GIT_AUTHOR_EMAIL: "sample@example.invalid",
  GIT_COMMITTER_NAME: "Sample", GIT_COMMITTER_EMAIL: "sample@example.invalid",
};

/** Makes a clone with two commits on main and gives a function that runs commands in it. */
function makeClone() {
  const root = makeRepo({});
  const shell = (code: string, cwd = join(root, "clone")) => run("bash", ["-c", code], gitIdentity, cwd);
  const prepared = shell([
    "set -e", "git init -q --bare -b main origin.git", "git clone -q origin.git clone", "cd clone", "git checkout -q -B main",
    "git commit -q --allow-empty -m one", "git commit -q --allow-empty -m two", "git push -q origin main",
  ].join("\n"), root);
  expect(prepared.status, prepared.output).toBe(0);
  const remote = (ref: string) => shell(`git ls-remote origin ${ref} | cut -f1`).output.trim();
  return { shell, remote };
}

const withValue = (code: string, name: string, value: string) => {
  const line = new RegExp(`^${name}=.*$`, "m");
  expect(code).toMatch(line);
  return code.replace(line, `${name}=${value}`);
};

test("the command of the guide puts the release tag on main", () => {
  const { shell, remote } = makeClone();
  const code = withValue(command("version="), "version", "v1.0.0");
  const result = shell(withValue(code, "commit", "origin/main"));
  expect(result.status, result.output).toBe(0);
  expect(remote("refs/tags/v1.0.0")).toBe(remote("refs/heads/main"));
  expect(remote("refs/tags/v1")).toBe("");
});

test("the command of the guide makes v1, moves it and moves it back to the previous commit", () => {
  const { shell, remote } = makeClone();
  shell("git tag v1.0.0 main~1 && git tag -a -m sample v1.1.0 main && git push -q origin v1.0.0 v1.1.0");
  const move = (target: string) => shell(withValue(command("target="), "target", target));
  const [one, two] = ["main~1", "main"].map((ref) => shell(`git rev-parse ${ref}`).output.trim());
  for (const [target, commit, previous] of [
    ["v1.0.0", one, "none"], ["v1.1.0", two, one], [one!, one, two],
  ]) {
    const result = move(target!);
    expect(result.status, result.output).toBe(0);
    expect(result.output).toContain(`previous commit of v1: ${previous}`);
    expect(remote("refs/tags/v1")).toBe(commit);
  }
  expect(move("v9.9.9").status).not.toBe(0);
  expect(remote("refs/tags/v1")).toBe(one);
});

test("the commands of the guide pass shellcheck", () => {
  const files = Object.fromEntries(blocks.map((code, index) => [`block-${index}.sh`, `#!/usr/bin/env bash\n${code}`]));
  const result = runScript("check-shellcheck.sh", [makeRepo(files)]);
  expect(result.status, result.output).toBe(0);
});
