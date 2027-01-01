import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const load = (path: string) => parse(readFileSync(join(repoRoot, path), "utf8"));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/typescript-ci.yml");
const setup = load("typescript/setup/action.yml");
const crap = load("typescript/crap/action.yml");

test("the workflow has the specified inputs, and all are optional", () => {
  const { inputs } = workflow.on.workflow_call;
  expect(defaults(inputs)).toEqual({
    "working-directory": ".",
    "node-version": "24",
    "package-manager": "npm",
    "install-command": "",
    "format-command": "npm run format",
    "lint-command": "npm run lint",
    "typecheck-command": "npm run typecheck",
    "test-command": "npm run test",
    "coverage-command": "",
    "extra-setup-command": "",
    "extra-command": "",
    "crap-threshold": 6,
    "crap-command": "",
    "crap-sources": "src scripts",
    "coverage-file": "",
    "run-format": true,
    "run-lint": true,
    "run-typecheck": true,
    "run-crap": true,
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": 20,
  });
  for (const input of Object.values<{ required?: boolean }>(inputs)) expect(input.required ?? false).toBe(false);
  expect(workflow.permissions).toEqual({ contents: "read" });
});

test("each job installs the project, runs the extra setup and then its command", () => {
  expect(Object.keys(workflow.jobs)).toEqual(["format", "lint", "typecheck", "test", "crap"]);
  for (const [id, job] of Object.entries<any>(workflow.jobs)) {
    const [checkout, install, extra, main] = job.steps;
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    expect(install.uses).toBe("$/typescript/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    expect(main.env?.COMMAND ?? main.uses).toBe(id === "crap" ? "$/typescript/crap" : `\${{ inputs.${id}-command }}`);
    expect(job.if).toBe(id === "test" ? undefined : `inputs.run-${id}`);
  }
});

test("the workflow passes each input of the actions and uses each of its own inputs", () => {
  const [, install] = workflow.jobs.test.steps;
  expect(Object.keys(install.with)).toEqual(Object.keys(setup.inputs));
  const passed = Object.keys(workflow.jobs.crap.steps[3].with);
  expect(passed).toEqual(Object.keys(crap.inputs).filter((name) => name !== "node-version"));
  const jobs = JSON.stringify(workflow.jobs);
  for (const name of Object.keys(workflow.on.workflow_call.inputs)) expect(jobs).toContain(`inputs.${name}`);
});

test("the setup action has the specified defaults", () => {
  expect(defaults(setup.inputs)).toEqual({
    "node-version": "24", "package-manager": "npm", "working-directory": ".", "install-command": "",
  });
});

test("the packages that the CRAP action installs include the compiler", () => {
  expect(Object.keys(load("package.json").dependencies)).toEqual(["typescript"]);
});

const fakeTool = '#!/bin/sh\n[ "$1" = --version ] && { echo "$YARN"; exit "${VERSION_STATUS:-0}"; }\necho "$(basename "$0") $*"\n';

function install(env: Record<string, string>) {
  const tools = Object.fromEntries(["npm", "pnpm", "yarn", "corepack"].map((name) => [name, fakeTool]));
  return runScript("install-typescript.sh", [], { PATH: `${makeRepo(tools)}:${process.env.PATH}`, YARN: "4.1.0", ...env });
}

test.each([
  [{}, "npm ci\n"],
  [{ PACKAGE_MANAGER: "npm" }, "npm ci\n"],
  [{ PACKAGE_MANAGER: "pnpm" }, "corepack enable\npnpm install --frozen-lockfile\n"],
  [{ PACKAGE_MANAGER: "yarn" }, "corepack enable\nyarn install --immutable\n"],
  [{ PACKAGE_MANAGER: "yarn", YARN: "1.22.22" }, "corepack enable\nyarn install --frozen-lockfile\n"],
  [{ INSTALL_COMMAND: "npm install && echo done" }, "npm install\ndone\n"],
  [{ PACKAGE_MANAGER: "pnpm", INSTALL_COMMAND: "pnpm install" }, "corepack enable\npnpm install\n"],
])("the install script with %j", (env, output) => {
  expect(install(env)).toEqual({ status: 0, output });
});

test("an unknown package manager and a failed install are errors", () => {
  expect(install({ PACKAGE_MANAGER: "other" })).toMatchObject({ status: 2, output: expect.stringContaining("other") });
  expect(install({ INSTALL_COMMAND: "false; echo no" })).toEqual({ status: 1, output: "" });
});

test("a failed Yarn version check stops the default install only", () => {
  const env = { PACKAGE_MANAGER: "yarn", VERSION_STATUS: "3" };
  expect(install(env)).toEqual({ status: 3, output: "corepack enable\n" });
  expect(install({ ...env, INSTALL_COMMAND: "echo custom" })).toEqual({ status: 0, output: "corepack enable\ncustom\n" });
});

test.each([
  ["npm run test", "run test -- --coverage"],
  ["./npm test", "test -- --coverage"],
  ["npm run test\n", "run test -- --coverage"],
  ["npm\ttest", "test -- --coverage"],
  ["npm test --\t--bail", "test -- --bail --coverage"],
  ["npm test;\n", "test -- --coverage"],
  ["npm test -- --bail", "test -- --bail --coverage"],
  ["true && npm test", "test -- --coverage"],
  ["CI=1 npm test", "test -- --coverage"],
  ["pnpm run test", "run test --coverage"],
  ["npm --version && pnpm exec vitest run", "exec vitest run --coverage"],
])("the default coverage command for %j", (command, args) => {
  const tool = '#!/bin/sh\n[ "$1" = --version ] || echo "$*"\n';
  const root = makeRepo({ npm: tool, pnpm: tool });
  const env = { PATH: `${root}:${process.env.PATH}`, TEST_COMMAND: command };
  expect(runScript("coverage-typescript.sh", [], env, root)).toEqual({ status: 0, output: `${args}\n` });
});

test("the coverage command of the caller replaces the default, and its failure is a failure", () => {
  const env = { TEST_COMMAND: "echo test", COVERAGE_COMMAND: "echo own" };
  expect(runScript("coverage-typescript.sh", [], env)).toEqual({ status: 0, output: "own\n" });
  expect(runScript("coverage-typescript.sh", [], { ...env, COVERAGE_COMMAND: "false | cat" }).status).toBe(1);
});

test("the self-test calls the workflow with the defaults and with other inputs", () => {
  const { jobs } = load(".github/workflows/selftest-typescript.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/typescript-ci.yml");
  expect(calls).toHaveLength(2);
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/typescript" });
  expect(calls[1].with["crap-threshold"]).toBe(4);
});

test("the sample project has the scripts that the workflow defaults call", () => {
  const { scripts } = load("fixtures/typescript/package.json");
  expect(Object.keys(scripts)).toEqual(["format", "lint", "typecheck", "test"]);
  expect(run("npm", ["run", "format"], {}, join(repoRoot, "fixtures/typescript")).status).toBe(0);
});
