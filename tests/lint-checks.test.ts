import { join } from "node:path";
import { expect, test } from "vitest";
import { makeRepo, runScript } from "./helpers.ts";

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

test("shellcheck fails on a bad script", () => {
  const root = makeRepo({ "a/bad.sh": "#!/usr/bin/env bash\necho $1\n" });
  const result = runScript("check-shellcheck.sh", [root]);
  expect(result.output).toContain("SC2086");
  expect(result.status).not.toBe(0);
});

test("a tool version without a known checksum is an error", () => {
  const result = runScript("ensure-tool.sh", ["shellcheck"], { SHELLCHECK_VERSION: "0.0.1" });
  expect(result.output).toContain("SHELLCHECK_SHA256");
  expect(result.status).not.toBe(0);
});

test("a download with a wrong checksum is an error", () => {
  const root = makeRepo({});
  const result = runScript("ensure-tool.sh", ["shellcheck"], {
    SHELLCHECK_SHA256: "0".repeat(64), TOOLS_DIR: join(root, "tools"), TOOLS_IGNORE_PATH: "1",
  });
  expect(result.output).toContain("checksum");
  expect(result.status).not.toBe(0);
});
