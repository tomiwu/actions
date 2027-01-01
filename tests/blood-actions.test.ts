import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const load = (path: string) => parse(read(path));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/blood-ci.yml");
const setup = load("blood/setup/action.yml");
const crap = load("blood/crap/action.yml");
const update = load(".github/workflows/update-blood.yml");
const updatePins = load("blood/update-pins/action.yml");
const COMMIT = expect.stringMatching(/^[0-9a-f]{40}$/);

test("the CI workflow has the specified inputs, and all are optional", () => {
  const { inputs } = workflow.on.workflow_call;
  expect(defaults(inputs)).toEqual({
    "working-directory": ".",
    "blood-version": "",
    "check-command": "blood check",
    "lint-command": "blood lint",
    "test-command": "blood test",
    "build-command": "blood build --release",
    "extra-setup-command": "",
    "extra-command": "",
    "artifact-name": "blood-build",
    "artifact-path": "",
    "crap-threshold": 6,
    "crap-command": "",
    "crap-coverage-file": "",
    "crap4blood-version": COMMIT,
    "bloodwork-version": COMMIT,
    "run-check": true,
    "run-lint": true,
    "run-build": true,
    "run-crap": true,
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": 20,
  });
  for (const input of Object.values<{ required?: boolean }>(inputs)) expect(input.required ?? false).toBe(false);
  expect(workflow.permissions).toEqual({ contents: "read" });
});

test("each CI job sets up Blood, runs the extra setup and then its command", () => {
  expect(Object.keys(workflow.jobs)).toEqual(["check", "lint", "test", "build", "crap"]);
  for (const [id, job] of Object.entries<any>(workflow.jobs)) {
    const [checkout, install, extra, main] = job.steps;
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    expect(install.uses).toBe("$/blood/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    if (id === "crap") expect(main.uses).toBe("$/blood/crap");
    else expect(main.env.COMMAND).toBe(`\${{ inputs.${id}-command }}`);
    expect(job.if).toBe(id === "test" ? undefined : `inputs.run-${id}`);
  }
});

test.each([[workflow, setup, "check", 1], [workflow, crap, "crap", 3], [update, updatePins, "update", 1]])(
  "a workflow passes each input of its action with the same default (%#)", (caller, action, job, step) => {
    const shared = defaults(caller.on.workflow_call.inputs);
    // The Node.js version is only for the scripts of this repository. The token is a secret of the workflow.
    const names = Object.keys(action.inputs).filter((name) => !["node-version", "token"].includes(name));
    expect(Object.keys(caller.jobs[job].steps[step].with).filter((name) => name !== "token")).toEqual(names);
    for (const name of names) expect([name, action.inputs[name].default]).toEqual([name, String(shared[name])]);
  });

test.each([workflow, update])("a workflow uses each of its inputs (%#)", ({ on, jobs }) => {
  for (const name of Object.keys(on.workflow_call.inputs)) expect(JSON.stringify(jobs)).toContain(`inputs.${name}`);
});

test("the pinned tool commits are the defaults of the workflow", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const name of ["crap4blood", "bloodwork"]) expect(read("src/crap/blood.ts")).toContain(`"${shared[`${name}-version`]}"`);
});

test("the update workflow has only the necessary permissions and keeps the token out of the checkout", () => {
  const { on, permissions, jobs } = update;
  expect(defaults(on.workflow_call.inputs)).toEqual({
    "working-directory": ".",
    "manifest-files": "package.blood",
    "pin-files": "",
    "bloodwork-file": "",
    "extra-command": "",
    "branch-prefix": "deps/blood-",
    "ci-workflow": "ci.yml",
    "dry-run": false,
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": 10,
  });
  expect(on.workflow_call.secrets.token.required).toBe(false);
  expect(permissions).toEqual({});
  expect(jobs.update.permissions).toEqual({ actions: "write", contents: "write", "pull-requests": "write" });
  expect(jobs.update.steps[0].with["persist-credentials"]).toBe(false);
  expect(jobs.update.steps[1]).toMatchObject({ uses: "$/blood/update-pins", with: { token: "${{ secrets.token || github.token }}" } });
});

test.each([["clang", ""], ["ld.lld", ""], ["", "no apt"]])("setup installs Clang and lld only when %j is missing", (missing, outcome) => {
  const tool = '#!/bin/sh\necho "$0 $*" >> "$LOG"\n';
  const files: Record<string, string> = { "bin/sudo": tool, "bin/bash": '#!/bin/sh\nexec /bin/bash "$@"\n', log: "" };
  for (const name of ["clang", "ld.lld"]) if (name !== missing) files[`bin/${name}`] = tool;
  const root = makeRepo(files);
  // Only the directory with the fake tools is in PATH.
  const result = runScript("install-clang.sh", [], { PATH: `${root}/bin`, LOG: `${root}/log` });
  expect(result.status, result.output).toBe(0);
  const log = readFileSync(join(root, "log"), "utf8");
  if (outcome) expect(log).toBe("");
  else expect(log).toMatch(/sudo apt-get update.*\n.*sudo apt-get install -y clang lld\n/);
});

test("the self-tests call both workflows and the sample projects exist", () => {
  const { jobs } = load(".github/workflows/selftest-blood.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/blood-ci.yml");
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/blood" });
  expect(calls[1].with["crap-threshold"]).toBe(4);
  expect(jobs.artifact.steps[0].with.name).toBe(calls[1].with["artifact-name"]);
  const updates = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/update-blood.yml");
  expect(updates.map((job) => job.with["dry-run"])).toEqual([true]);
  for (const call of [...calls, ...updates]) expect(existsSync(join(repoRoot, call.with["working-directory"]))).toBe(true);
});
