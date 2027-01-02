import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { anchors, codeBlock, codeBlocks, makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const path = "docs/migration/image-token-saver.md";
const read = (file: string) => readFileSync(join(repoRoot, file), "utf8");
const issue = read(path);
const caller = codeBlock(issue, "yaml", "uses:");
const { ci, gate } = parse(caller).jobs;
const oldJobs = ["format", "lint", "typecheck", "test", "crap"];
const section = (title: string) => issue.split(`\n## ${title}\n`)[1]!.split("\n## ")[0]!;

test("the issue text has all sections", () => {
  expect(anchors(issue)).toEqual([
    "migrate-ci-to-tomiwuactionsv1",
    "goal",
    "before-you-start",
    "current-state",
    "change",
    "caller-workflow",
    "dependabot",
    "known-differences",
    "branch-protection",
    "cleanup",
    "acceptance-criteria",
    "rollback",
  ]);
});

test("the caller workflow passes actionlint", () => {
  const result = runScript("check-actionlint.sh", [makeRepo({ ".github/workflows/ci.yml": caller })]);
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain("1 workflow(s)");
});

test("the caller uses the TypeScript workflow with inputs that exist", () => {
  const workflow = ".github/workflows/typescript-ci.yml";
  const { on, jobs } = parse(read(workflow));
  expect(ci.uses).toBe(`tomiwu/actions/${workflow}@v1`);
  for (const key of Object.keys(ci.with)) expect(on.workflow_call.inputs).toHaveProperty(key);
  expect(Object.keys(jobs)).toEqual(oldJobs);
});

test("the caller keeps the current commands, versions and CRAP gate", () => {
  expect(ci.with).toMatchObject({
    "node-version": "24.22.3",
    "runs-on": "ubuntu-latest",
    "format-command": "npm run format",
    "lint-command": "npm run lint",
    "typecheck-command": "npm run typecheck",
    "test-command": "ffmpeg -version\nnpm run test\n",
    "coverage-command": "true",
    "crap-command": "npm run crap",
    "crap-threshold": 6,
  });
});

test("the setup command puts the media tool on the PATH of the test command", () => {
  const root = makeRepo({
    "bin/npm": `#!/usr/bin/env bash
set -euo pipefail
echo "npm $*"
[[ $1 == install ]] || exit 0
mkdir -p "$3/node_modules/ffmpeg-static"
printf '#!/bin/sh\\necho "ffmpeg $*"\\n' > "$3/node_modules/ffmpeg-static/ffmpeg"
chmod +x "$3/node_modules/ffmpeg-static/ffmpeg"
`,
  });
  const PATH = `${root}/bin:${process.env.PATH}`;
  const execute = (command: string, env: Record<string, string>) =>
    run("bash", ["-eo", "pipefail", "-c", command], env, root);

  const setup = execute(ci.with["extra-setup-command"], {
    PATH, RUNNER_TEMP: join(root, "temp"), GITHUB_PATH: join(root, "path"),
  });
  expect(setup.status, setup.output).toBe(0);
  expect(setup.output).toContain("ffmpeg-static@5.3.0");

  const added = readFileSync(join(root, "path"), "utf8").trim();
  const tests = execute(ci.with["test-command"], { PATH: `${added}:${PATH}` });
  expect(tests).toEqual({ status: 0, output: "ffmpeg -version\nnpm run test\n" });
});

test("gate is the gate job of docs/gate-job.md", () => {
  expect(gate).toEqual(parse(read("fixtures/gate/.github/workflows/ci.yml")).jobs.gate);
});

test("the Dependabot configuration updates the actions", () => {
  const config = codeBlock(issue, "yaml", "package-ecosystem");
  expect(parse(config)).toMatchObject({
    version: 2,
    updates: [{ "package-ecosystem": "github-actions", directory: "/", schedule: { interval: "weekly" } }],
  });
});

test("the commands add gate first, then remove the old checks, and restore them in a rollback", () => {
  const commands = codeBlocks(issue, "bash").filter((code) => code.includes("--method"));
  const changes = commands.map((code) => [
    ...Array.from(code.matchAll(/--method (\w+)/g), ([, method]) => method),
    ...Array.from(code.matchAll(/contexts\[\]=([\w-]+)/g), ([, name]) => name),
  ]);
  expect(changes).toEqual([
    ["POST", "gate"],
    ["DELETE", ...oldJobs],
    ["POST", ...oldJobs],
    ["DELETE", "gate"],
  ]);
});

test("the acceptance criteria check the old jobs, gate, the protection and force-push", () => {
  const criteria = section("Acceptance criteria");
  for (const item of [
    "All old checks also run as `ci / <old name>` with the same commands",
    "`gate` is green.",
    "The branch protection requires only `gate`.",
    "Force-push stays off.",
  ]) expect(criteria).toContain(`- [ ] ${item}`);
});

test("each step number in the text points to the step that it names", () => {
  const steps = Array.from(section("Branch protection").matchAll(/^(\d+)\. (.+)$/gm), ([, number, text]) => ({ number, text: text! }));
  const step = (start: string) => steps.find(({ text }) => text.startsWith(start))!.number;
  const labelled = new Map(Array.from(issue.matchAll(/^Step (\d+):\n+```bash\n([\s\S]*?)```/gm), ([, n, code]) => [n, code!]));
  const [record, add, remove] = ["Record the protection", "Add `gate`", "Remove the five old names"].map(step);

  expect(labelled.get(add!)).toMatch(/--method POST .*contexts\[\]=gate'$/m);
  expect(labelled.get(remove!)).toContain("--method DELETE");
  expect(Array.from(issue.matchAll(/\(step (\d+)\)/g), ([, n]) => n)).toEqual([add]);
  expect(Array.from(issue.matchAll(/command of step (\d+)/g), ([, n]) => n)).toEqual([record, record]);
});

test("the shell blocks pass shellcheck", () => {
  const scripts = [...codeBlocks(issue, "bash"), ci.with["extra-setup-command"], ci.with["test-command"]];
  const files = scripts.map((code, index) => [`block-${index}.sh`, `#!/usr/bin/env bash\n${code}`]);
  const result = runScript("check-shellcheck.sh", [makeRepo(Object.fromEntries(files))]);
  expect(result.status, result.output).toBe(0);
});

// The text goes to a different repository. Thus a relative link does not work there.
test("each link is absolute and goes to a file and a heading that exist here", () => {
  const links = Array.from(issue.matchAll(/\]\(([^)]+)\)/g), ([, link]) => link!);
  expect(links.length).toBeGreaterThan(0);
  for (const link of links) {
    const match = /^https:\/\/github\.com\/tomiwu\/actions\/blob\/main\/([^#]+)(?:#(.+))?$/.exec(link);
    expect(match, link).not.toBeNull();
    const [, file, anchor] = match!;
    expect(existsSync(join(repoRoot, file!)), link).toBe(true);
    if (anchor) expect(anchors(read(file!)), link).toContain(anchor);
  }
});

test("the issue text names only this repository and the pilot", () => {
  const names = Array.from(issue.matchAll(/tomiwu\/([\w-]+)/g), ([, name]) => name);
  expect(new Set(names)).toEqual(new Set(["actions", "image-token-saver"]));
});

test("the migration guide links to the issue text", () => {
  expect(read("docs/migration/README.md")).toContain("(image-token-saver.md)");
});
