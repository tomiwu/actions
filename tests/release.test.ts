import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { release, releaseFlags } from "../src/release.ts";
import { makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const sha256 = (text: string) => createHash("sha256").update(text).digest("hex");
const files = { "release-b/tool-10.txt": "ten\n", "release-b/tool-2.txt": "two\n", "release-a/Zip.zip": "zip\n" };
const sums = `${sha256("zip\n")}  Zip.zip\n${sha256("ten\n")}  tool-10.txt\n${sha256("two\n")}  tool-2.txt\n`;

function prepare(artifacts: Record<string, string> = files, changes = {}) {
  const root = makeRepo(Object.fromEntries(Object.entries(artifacts).map(([name, text]) => [`assets/${name}`, text])));
  const directory = join(root, "assets");
  const calls: string[][] = [];
  const options = {
    ref: "refs/tags/v1.2.3", repository: "owner/sample", directory, checksumFile: "SHA256SUMS",
    draft: false, prerelease: false, dryRun: false, ...changes,
  };
  return { directory, calls, start: () => release(options, (...args) => void calls.push(args)) };
}

test.each(["v1.2.3", "v0.10.0", "v1.2.3-rc.1", "v1.2.3-beta-2", "v0.0.0-0.01a"])("the tag %s makes a release", (tag) => {
  const { calls, start } = prepare(files, { ref: `refs/tags/${tag}` });
  expect(start().message).toContain(tag);
  expect(calls).toHaveLength(1);
  expect(calls[0]!.slice(0, 3)).toEqual(["release", "create", tag]);
});

test.each(["v1", "v1.2"])("the moving tag %s does not start a release and is not an error", (tag) => {
  const { directory, calls, start } = prepare(files, { ref: `refs/tags/${tag}` });
  expect(start()).toEqual({ message: expect.stringContaining("moving tag"), checksums: "" });
  expect(calls).toEqual([]);
  expect(existsSync(join(directory, "SHA256SUMS"))).toBe(false);
});

test.each([
  "refs/heads/main", "refs/heads/v1.2.3", "refs/pull/7/merge", "refs/tags/1.2.3", "refs/tags/v1.2.3.4", "refs/tags/v1.2.3-",
  "refs/tags/v1.2.3-rc..1", "refs/tags/v1.2.3+build", "refs/tags/v1.2.3rc1", "refs/tags/x/v1.2.3", "refs/tags/latest", "",
  "refs/tags/v01.2.3", "refs/tags/v1.02.3", "refs/tags/v1.2.03", "refs/tags/v1.2.3-01", "refs/tags/v1.2.3-rc.01",
  "refs/tags/v1.2.3-rc_1",
])("the ref %j is an error", (ref) => {
  const { calls, start } = prepare(files, { ref });
  expect(start).toThrow("vX.Y.Z");
  expect(calls).toEqual([]);
});

test("the checksum file has one line for each file, sorted by file name, and sha256sum accepts it", () => {
  const { directory, start } = prepare();
  expect(start().checksums).toBe(sums);
  expect(readFileSync(join(directory, "SHA256SUMS"), "utf8")).toBe(sums);
  const flat = makeRepo({ "Zip.zip": "zip\n", "tool-10.txt": "ten\n", "tool-2.txt": "two\n", SHA256SUMS: sums });
  expect(run("sha256sum", ["--check", "--strict", "SHA256SUMS"], {}, flat).status).toBe(0);
});

test("the release has generated notes, all files and the checksum file", () => {
  const { directory, calls, start } = prepare();
  start();
  expect(calls).toEqual([[
    "release", "create", "v1.2.3", "--repo", "owner/sample", "--verify-tag", "--generate-notes",
    "--draft=false", "--prerelease=false",
    ...["release-a/Zip.zip", "release-b/tool-10.txt", "release-b/tool-2.txt", "SHA256SUMS"].map((name) => join(directory, name)),
  ]]);
});

test("the caller selects a draft, a prerelease and the checksum file", () => {
  const { directory, calls, start } = prepare(files, { draft: true, prerelease: true, checksumFile: "sums.txt" });
  start();
  expect(calls[0]).toEqual(expect.arrayContaining(["--draft=true", "--prerelease=true", join(directory, "sums.txt")]));
});

test("a dry run makes the checksum file for each ref and does not make a release", () => {
  const { directory, calls, start } = prepare(files, { dryRun: true, ref: "refs/pull/7/merge" });
  expect(start()).toEqual({ message: expect.stringContaining("dry run"), checksums: sums });
  expect(readFileSync(join(directory, "SHA256SUMS"), "utf8")).toBe(sums);
  expect(calls).toEqual([]);
});

test.each([
  ["no directory", {}, {}, "no artifact"],
  ["the same name two times", { "a/tool": "1", "b/tool": "2" }, {}, "tool"],
  ["a file with the name of the checksum file", { SHA256SUMS: "" }, {}, "SHA256SUMS"],
  ["a space in a name", { "my tool": "1" }, {}, "my tool"],
  ["a line break in a name", { "a\nb": "1" }, {}, "a\\nb"],
  ["a period at the start of a name", { ".tool": "1" }, {}, ".tool"],
  ["a period at the end of a name", { "tool.": "1" }, {}, "tool."],
  ["a directory in the checksum file name", files, { checksumFile: "../sums" }, "../sums"],
  ["an empty checksum file name", files, { checksumFile: "" }, '""'],
])("%s is an error, also in a dry run", (_name, artifacts, changes, message) => {
  for (const dryRun of [false, true]) {
    const { calls, start } = prepare(artifacts, { ...changes, dryRun });
    expect(start).toThrow(message);
    expect(calls).toEqual([]);
  }
});

function runMain(env: Record<string, string>) {
  const root = makeRepo({
    "bin/gh": '#!/bin/sh\necho "$*" >> "$LOG"\nexit "${GH_STATUS:-0}"\n', "assets/tool": "1", log: "", output: "",
  });
  const result = run("node", [join(repoRoot, "src/release.ts")], {
    PATH: `${join(root, "bin")}:${process.env.PATH}`, LOG: join(root, "log"), GITHUB_OUTPUT: join(root, "output"),
    GITHUB_REF: "refs/tags/v1.2.3", GITHUB_REPOSITORY: "owner/sample", ASSETS: join(root, "assets"),
    CHECKSUM_FILE: "SHA256SUMS", DRAFT: "false", PRERELEASE: "false", DRY_RUN: "false", ...env,
  });
  return { ...result, log: readFileSync(join(root, "log"), "utf8"), outputs: readFileSync(join(root, "output"), "utf8") };
}

test("the script runs outside Actions with the values of the environment", () => {
  const published = runMain({ PRERELEASE: "true" });
  expect(published).toMatchObject({ status: 0, output: expect.stringContaining("::notice::") });
  expect(published.log).toContain("release create v1.2.3 --repo owner/sample");
  expect(published.log).toContain("--draft=false --prerelease=true");
  expect(published.outputs).toBe(`checksums<<END_OF_CHECKSUMS\n${sha256("1")}  tool\nEND_OF_CHECKSUMS\n`);
  expect(runMain({ DRAFT: "true" }).log).toContain("--draft=true --prerelease=false");
  expect(runMain({ DRY_RUN: "true" })).toMatchObject({ status: 0, log: "", outputs: published.outputs });
});

test("the script fails for an incorrect ref and for a failure of gh", () => {
  const error = { status: 1, output: expect.stringContaining("::error::"), outputs: "" };
  expect(runMain({ GITHUB_REF: "refs/heads/main" })).toMatchObject({ ...error, log: "" });
  expect(runMain({ GH_STATUS: "4" })).toMatchObject(error);
});

test("release flags default to false and accept both letter cases", () => {
  expect(releaseFlags({})).toEqual({ draft: false, prerelease: false, dryRun: false });
  expect(releaseFlags({ DRAFT: "true", PRERELEASE: "FALSE", DRY_RUN: "True" })).toEqual({
    draft: true, prerelease: false, dryRun: true,
  });
  expect(() => releaseFlags({ DRY_RUN: "" })).toThrow("DRY_RUN");
});

test.each(["DRY_RUN", "DRAFT", "PRERELEASE"])("an invalid %s value cannot publish a release", (name) => {
  expect(runMain({ [name]: "yes" })).toMatchObject({ status: 1, log: "", outputs: "", output: expect.stringContaining(name) });
});

const workflow = parse(read(".github/workflows/release.yml"));
const action = parse(read("release/action.yml"));
const permissions = { contents: "write" };
const shared = {
  "artifact-name": "release-artifacts", "checksum-file": "SHA256SUMS", draft: false, prerelease: false, "dry-run": false,
};

test("the workflow has the specified inputs and permissions, and passes the inputs to the action", () => {
  expect(Object.keys(workflow.on)).toEqual(["workflow_call"]);
  const { inputs, outputs } = workflow.on.workflow_call;
  const defaults = { ...shared, "runs-on": "ubuntu-24.04", "timeout-minutes": 10 };
  expect(Object.keys(inputs)).toHaveLength(Object.keys(defaults).length);
  for (const [name, value] of Object.entries(defaults)) {
    expect(inputs[name]).toMatchObject({ type: typeof value, default: value });
  }
  expect(workflow.permissions).toEqual({});
  const job = workflow.jobs.release;
  expect(job.permissions).toEqual(permissions);
  const [step] = job.steps;
  expect(step.uses).toBe("$/release");
  for (const [name, value] of Object.entries(shared)) {
    expect(step.with[name]).toBe(`\${{ inputs.${name} }}`);
    expect(action.inputs[name].default).toBe(String(value));
  }
  expect(outputs.checksums.value).toBe("${{ jobs.release.outputs.checksums }}");
  expect(job.outputs.checksums).toBe(`\${{ steps.${step.id}.outputs.checksums }}`);
});

const [setup, download, , main] = action.runs.steps;

function prepareDownload(pattern: string) {
  const root = makeRepo({ output: "" });
  const output = join(root, "output");
  expect(setup.env?.ARTIFACT_NAME).toBe("${{ inputs.artifact-name }}");
  const result = run("bash", ["-eo", "pipefail", "-c", setup.run], {
    ARTIFACT_NAME: pattern, GITHUB_OUTPUT: output, RUNNER_TEMP: root,
  });
  const directory = /^directory=(.+)$/m.exec(readFileSync(output, "utf8"))?.[1] ?? "";
  return { ...result, directory };
}

test.each(["", "   "])("the action rejects a blank pattern %j before it can download all artifacts", (pattern) => {
  expect(prepareDownload(pattern)).toMatchObject({ status: 1, output: expect.stringContaining("artifact-name") });
});

test("the action passes the directory and release options to the script", () => {
  expect(download.uses).toMatch(/^actions\/download-artifact@/);
  expect(download.with).toEqual({ pattern: "${{ inputs.artifact-name }}", path: `${main.env.ASSETS}/.artifacts` });
  expect(main.env).toEqual({
    GH_TOKEN: "${{ github.token }}",
    ASSETS: `\${{ steps.${setup.id}.outputs.directory }}`,
    CHECKSUM_FILE: "${{ inputs.checksum-file }}",
    DRAFT: "${{ inputs.draft }}",
    PRERELEASE: "${{ inputs.prerelease }}",
    DRY_RUN: "${{ inputs.dry-run }}",
  });
  expect(action.outputs.checksums.value).toBe(`\${{ steps.${main.id}.outputs.checksums }}`);
});

test("the action keeps an artifact directory separate from a checksum file with the same name", () => {
  const { status, directory } = prepareDownload("release-*");
  expect(status).toBe(0);
  expect(directory).toBeTruthy();
  const env = { ASSETS: directory, DRY_RUN: "true", CHECKSUM_FILE: "release-other" };
  expect(runMain(env)).toMatchObject({ status: 1, log: "", output: expect.stringContaining("no artifact") });
  const artifact = join(download.with.path.replace(main.env.ASSETS, directory), env.CHECKSUM_FILE);
  mkdirSync(artifact, { recursive: true });
  writeFileSync(join(artifact, "tool"), "sample");
  expect(runMain(env)).toMatchObject({ status: 0, log: "" });
  expect(readFileSync(join(env.ASSETS, env.CHECKSUM_FILE), "utf8")).toBe(`${sha256("sample")}  tool\n`);
});

const selfTest = parse(read(".github/workflows/selftest-release.yml"));
const sampleText = /```yaml\n([\s\S]*?)```/.exec(read("docs/release.md"))![1]!;
const sample = parse(sampleText);
const calls = (caller: any) =>
  Object.values<any>(caller.jobs).filter((job) => job.uses?.includes("/.github/workflows/release.yml"));

test("each call in the self-test is a dry run, and a job checks its checksums", () => {
  expect(calls(selfTest)).toHaveLength(2);
  for (const job of calls(selfTest)) expect(job.with["dry-run"]).toBe(true);
  expect(selfTest.jobs.check.needs).toEqual(["defaults", "custom"]);
});

test("the self-test checks both outputs against the release fixtures", () => {
  const check = selfTest.jobs.check.steps.at(-1);
  expect(check.env).toEqual({
    DEFAULTS: "${{ needs.defaults.outputs.checksums }}",
    CUSTOM: "${{ needs.custom.outputs.checksums }}",
  });
  expect(check["working-directory"]).toBe("fixtures/release");
  const dir = join(repoRoot, check["working-directory"]);
  const line = (file: string) => `${sha256(readFileSync(join(dir, file), "utf8"))}  ${file}`;
  const defaults = [line("alpha.txt"), line("beta.txt")].join("\n");
  const custom = `${defaults}\n${line("gamma.txt")}`;
  const compare = (DEFAULTS: string, CUSTOM: string) =>
    run("bash", ["-eo", "pipefail", "-c", check.run], { DEFAULTS, CUSTOM }, dir).status;
  expect(compare(defaults, custom)).toBe(0);
  expect(compare(custom, custom)).toBe(1);
  expect(compare(defaults, defaults)).toBe(1);
});

test.each([["the sample caller", sample], ["the self-test", selfTest]])(
  "%s uses the permissions and known inputs", (_name, caller) => {
    expect(caller.permissions).toEqual({ contents: "read" });
    expect(calls(caller).length).toBeGreaterThan(0);
    for (const job of calls(caller)) {
      expect(job.permissions).toEqual(permissions);
      for (const name of Object.keys(job.with ?? {})) expect(workflow.on.workflow_call.inputs).toHaveProperty(name);
    }
  },
);

test("the sample caller starts on a version tag and passes actionlint", () => {
  expect(sample.on).toEqual({ push: { tags: ["v*"] } });
  const result = runScript("check-actionlint.sh", [makeRepo({ ".github/workflows/release.yml": sampleText })]);
  expect(result.status, result.output).toBe(0);
});
