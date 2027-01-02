import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const load = (path: string) => parse(read(path));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/kotlin-ci.yml");
const setup = load("kotlin/setup/action.yml");
const task = load("kotlin/run/action.yml");
const crap = load("kotlin/crap/action.yml");

test("the workflow has the specified inputs, and all are optional", () => {
  const { inputs } = workflow.on.workflow_call;
  expect(defaults(inputs)).toEqual({
    "working-directory": ".",
    "java-version": "25",
    "gradle-version": "",
    "gradle-cache-provider": "basic",
    "format-command": "ktlint",
    "lint-command": "detekt",
    "build-command": "./gradlew assemble",
    "test-command": "./gradlew test",
    "coverage-command": "./gradlew test jacocoTestReport",
    "extra-setup-command": "",
    "extra-command": "",
    "crap-threshold": 6,
    "crap-command": "",
    "crap-report": "",
    "crap-sources": "",
    "ktlint-version": "2.0.0",
    "ktlint-sha256": "",
    "detekt-version": "1.23.8",
    "detekt-sha256": "",
    "lizard-version": "1.26.3",
    "lizard-sha256": "",
    "run-format": true,
    "run-lint": true,
    "run-build": true,
    "run-crap": true,
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": 20,
  });
  for (const input of Object.values<{ required?: boolean }>(inputs)) expect(input.required ?? false).toBe(false);
  expect(workflow.permissions).toEqual({ contents: "read" });
});

test("each job sets up the tools, runs the extra setup and then its command", () => {
  expect(Object.keys(workflow.jobs)).toEqual(["format", "lint", "build", "test", "crap"]);
  for (const [id, job] of Object.entries<any>(workflow.jobs)) {
    const [checkout, install, extra, main] = job.steps;
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    expect(install.uses).toBe("$/kotlin/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    if (id === "crap") expect(main.uses).toBe("$/kotlin/crap");
    else expect(main.with?.command ?? main.env.COMMAND).toBe(`\${{ inputs.${id}-command }}`);
    expect(job.if).toBe(id === "test" ? undefined : `inputs.run-${id}`);
  }
});

test("the workflow passes each input of the actions and uses each of its own inputs", () => {
  const passed = (id: string, step: number) => Object.keys(workflow.jobs[id].steps[step].with);
  // The Node.js version is only for the scripts of this repository.
  expect(passed("test", 1)).toEqual(Object.keys(setup.inputs).filter((name) => name !== "node-version"));
  for (const id of ["format", "lint"]) expect(passed(id, 3)).toEqual(Object.keys(task.inputs));
  expect(passed("crap", 3)).toEqual(Object.keys(crap.inputs));
  const jobs = JSON.stringify(workflow.jobs);
  for (const name of Object.keys(workflow.on.workflow_call.inputs)) expect(jobs).toContain(`inputs.${name}`);
});

test("the actions have the same defaults as the workflow", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const { inputs } of [setup, task, crap]) {
    for (const [name, value] of Object.entries(defaults(inputs))) {
      if (name in shared) expect([name, value]).toEqual([name, String(shared[name])]);
    }
  }
  const [java, , gradle] = setup.runs.steps;
  expect(java.uses).toMatch(/^actions\/setup-java@/);
  expect(java.with.distribution).toBe("temurin");
  expect(gradle.uses).toMatch(/^gradle\/actions\/setup-gradle@/);
});

test("the pinned tool versions are the defaults of the workflow", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const name of ["ktlint", "detekt", "lizard"]) {
    expect(read("src/tools.ts")).toMatch(new RegExp(`${name}: \\{\\s+version: "${shared[`${name}-version`]}"`));
  }
});

// The fake tools have the pinned versions. Thus the script uses them from PATH.
const tool = (version: string) => `#!/bin/sh\n[ "$1" = --version ] && echo "${version}" && exit\necho "$(basename "$0") $*"\n`;

function runCommand(command: string, env: Record<string, string> = {}) {
  const root = makeRepo({ "bin/ktlint": tool("ktlint version 2.0.0"), "bin/detekt": tool("1.23.8") });
  return runScript("run-kotlin.sh", [command], { PATH: `${root}/bin:${process.env.PATH}`, ...env }, root);
}

test.each([
  ["ktlint", "ktlint \n"],
  ["detekt --config detekt.yml", "detekt --config detekt.yml\n"],
  ["echo a && ktlint 'src/**'\ndetekt", "a\nktlint src/**\ndetekt \n"],
  ["echo ./gradlew detekt", "./gradlew detekt\n"],
])("the command %j can use the pinned linters", (command, output) => {
  expect(runCommand(command)).toEqual({ status: 0, output });
});

test("the script installs a linter only for a command that starts it", () => {
  const env = { KTLINT_VERSION: "1.0.0", DETEKT_VERSION: "1.0.0" };
  expect(runCommand("echo ./gradlew detekt ktlintCheck", env).status).toBe(0);
  expect(runCommand("ktlint", env)).toMatchObject({ status: 2, output: expect.stringContaining("KTLINT_SHA256") });
  expect(runCommand("true; detekt", env)).toMatchObject({ status: 2, output: expect.stringContaining("DETEKT_SHA256") });
});

test("a failed command stops the script", () => {
  expect(runCommand("false | cat; echo no")).toEqual({ status: 1, output: "" });
});

test("the self-test calls the workflow with the defaults, and with a threshold of 4 and a Gradle version", () => {
  const { jobs } = load(".github/workflows/selftest-kotlin.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/kotlin-ci.yml");
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/kotlin" });
  expect(calls[1].with).toMatchObject({ "crap-threshold": 4, "gradle-version": "9.9.4" });
  for (const call of calls) expect(existsSync(join(repoRoot, call.with["working-directory"]))).toBe(true);
});
