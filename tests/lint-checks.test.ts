import { join } from "node:path";
import { expect, test } from "vitest";
import { gitFiles, runLint } from "../src/lint.ts";
import { makeRepo, runScript } from "./helpers.ts";

test("the linter receives its input and returns its exit code", () => {
  expect(runLint("bash", ["-c", 'read -r line && [ "$line" = sample ] && exit 3'], "sample\n")).toBe(3);
  expect(() => runLint("missing-lint-tool", [])).toThrow("ENOENT");
});

test("Git file selection skips ignored packages", () => {
  expect(gitFiles("**/vitest/package.json", "package.json")).toEqual(["package.json"]);
});

const workflow = (step: string) => `name: Sample
on: push
permissions:
  contents: read
jobs:
  sample:
    runs-on: ubuntu-24.04
    steps:
      - ${step}
`;
const action = (run: string) => `name: Sample
description: Sample action
inputs:
  version:
    description: Version
    default: "1"
runs:
  using: composite
  steps:
    - run: ${run}
      shell: bash
      env:
        VERSION: \${{ inputs.version }}
`;
const cleanWorkflow = workflow("run: echo ok");

test("actionlint passes on a clean workflow and a clean composite action", () => {
  const root = makeRepo({
    ".github/workflows/ci.yml": cleanWorkflow,
    "sample/setup/action.yml": action('echo "$VERSION"'),
  });
  const result = runScript("check-actionlint.sh", [root]);
  expect(result.output).toContain("1 workflow(s), 1 composite action(s)");
  expect(result.status).toBe(0);
});

test("actionlint fails on a bad workflow", () => {
  const root = makeRepo({ ".github/workflows/bad.yml": workflow("run: echo ${{ unknown.value }}") });
  const result = runScript("check-actionlint.sh", [root]);
  expect(result.output).toContain('undefined variable "unknown"');
  expect(result.status).not.toBe(0);
});

test("actionlint fails on a bad composite action", () => {
  const root = makeRepo({
    ".github/workflows/ci.yml": cleanWorkflow,
    "sample/setup/action.yml": action("echo ${{ inputs.missing }}"),
  });
  const result = runScript("check-actionlint.sh", [root]);
  expect(result.output).toContain('property "missing" is not defined');
  expect(result.output).toContain("sample/setup/action.yml");
  expect(result.status).not.toBe(0);
});

test("actionlint checks inline composite steps but skips JavaScript actions", () => {
  const root = makeRepo({
    "action.yaml": 'runs: { using: composite, steps: [{ run: "echo ${{ unknown.value }}", shell: bash }] }',
    "js/action.yml": "runs: { using: node24, main: index.js }",
  });
  const result = runScript("check-actionlint.sh", [root]);
  expect(result.output).toContain('undefined variable "unknown"');
  expect(result.output).toContain("1 composite action(s)");
  expect(result.status).toBe(1);
});

test("a composite run step needs a shell even though a workflow step does not", () => {
  const root = makeRepo({ "action.yml": action("echo ok").replace("      shell: bash\n", "") });
  const result = runScript("check-actionlint.sh", [root]);
  expect(result.output).toContain("shell");
  expect(result.status).not.toBe(0);
});

const callerOf = (path: string, input: string) => workflow(`uses: $/${path}\n        with: { ${input}: "2" }`);

test("actionlint checks the inputs of an action with the self-repository syntax", () => {
  const files = (input: string) => ({
    ".github/workflows/ci.yml": callerOf("sample/setup", input),
    "sample/setup/action.yml": action('echo "$VERSION"'),
  });
  expect(runScript("check-actionlint.sh", [makeRepo(files("version"))]).status).toBe(0);
  const result = runScript("check-actionlint.sh", [makeRepo(files("missing"))]);
  expect(result.output).toContain('input "missing" is not defined');
  expect(result.output).toContain(".github/workflows/ci.yml");
  expect(result.status).toBe(1);
});

test("a self-repository path that does not exist is an error", () => {
  const root = makeRepo({ ".github/workflows/ci.yml": callerOf("sample/none", "version") });
  const result = runScript("check-actionlint.sh", [root]);
  expect(result.output).toContain("$/sample/none");
  expect(result.status).not.toBe(0);
});

test("zizmor checks the composite actions outside .github by default", () => {
  const root = makeRepo({
    ".github/workflows/ci.yml": cleanWorkflow,
    "sample/setup/action.yml": action("echo ${{ inputs.version }}"),
  });
  const result = runScript("check-zizmor.sh", [], {}, root);
  expect(result.output).toContain("template-injection");
  expect(result.output).toContain("sample/setup/action.yml");
  expect(result.status).not.toBe(0);
});

test("zizmor passes on a clean workflow", () => {
  const root = makeRepo({ ".github/workflows/ci.yml": cleanWorkflow });
  expect(runScript("check-zizmor.sh", [join(root, ".github")]).status).toBe(0);
});

test("zizmor fails on a bad workflow", () => {
  const root = makeRepo({ ".github/workflows/bad.yml": workflow("run: echo ${{ github.event.issue.title }}") });
  const result = runScript("check-zizmor.sh", [join(root, ".github")]);
  expect(result.output).toContain("template-injection");
  expect(result.status).not.toBe(0);
});

test("shellcheck passes on a clean script", () => {
  const root = makeRepo({ "a/good.sh": '#!/usr/bin/env bash\necho "$1"\n' });
  const result = runScript("check-shellcheck.sh", [root]);
  expect(result.output).toContain("1 file(s)");
  expect(result.status).toBe(0);
});

test.each(["a/bad.sh", "a/é.sh", "a/bad\nname.sh"])("shellcheck fails on a bad script: %j", (name) => {
  const root = makeRepo({ [name]: "#!/usr/bin/env bash\necho $1\n" });
  const result = runScript("check-shellcheck.sh", [root]);
  expect(result.output).toContain("SC2086");
  expect(result.status).not.toBe(0);
});

test("a tool version without a known checksum is an error", () => {
  const result = runScript("ensure-tool.sh", ["shellcheck"], { SHELLCHECK_VERSION: "0.0.1" });
  expect(result.output).toContain("SHELLCHECK_SHA256");
  expect(result.status).not.toBe(0);
});

test("an old cache entry cannot bypass a checksum from the caller", () => {
  const root = makeRepo({
    "bin/curl": '#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\necho sample > "$2"\n',
    "tools/shellcheck-0.12.0/shellcheck": "#!/bin/sh\necho 'version: 0.12.0'\n",
  });
  const result = runScript("ensure-tool.sh", ["shellcheck"], {
    SHELLCHECK_SHA256: "0".repeat(64), TOOLS_DIR: join(root, "tools"),
    PATH: `${join(root, "bin")}:${process.env.PATH}`,
  });
  expect(result.output).toContain("checksum");
  expect(result.status).not.toBe(0);
});
