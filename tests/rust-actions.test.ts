import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const load = (path: string) => parse(read(path));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/rust-ci.yml");
const setup = load("rust/setup/action.yml");
const crap = load("rust/crap/action.yml");

test("the workflow has the specified inputs, and all are optional", () => {
  const { inputs } = workflow.on.workflow_call;
  expect(defaults(inputs)).toEqual({
    "working-directory": ".",
    "rust-toolchain": "1.101.0",
    targets: "",
    "format-command": "cargo fmt --check",
    "lint-command": "cargo clippy --all-targets -- -D warnings",
    "test-command": "cargo test",
    "build-command": "cargo build --release",
    "coverage-command": "",
    "extra-setup-command": "",
    "extra-command": "",
    "artifact-name": "rust-build",
    "artifact-path": "",
    "crap-threshold": 6,
    "crap-command": "",
    "crap-coverage-file": "",
    "cargo-llvm-cov-version": "0.9.4",
    "cargo-llvm-cov-sha256": "",
    "cargo-crap-version": "0.13.0",
    "cargo-crap-sha256": "",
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

test("each job sets up Rust, runs the extra setup and then its command", () => {
  expect(Object.keys(workflow.jobs)).toEqual(["format", "lint", "test", "build", "crap"]);
  for (const [id, job] of Object.entries<any>(workflow.jobs)) {
    const [checkout, install, extra, main] = job.steps;
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    expect(install.uses).toBe("$/rust/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    if (id === "crap") expect(main.uses).toBe("$/rust/crap");
    else expect(main.env.COMMAND).toBe(`\${{ inputs.${id}-command }}`);
    expect(job.if).toBe(id === "test" ? undefined : `inputs.run-${id}`);
  }
});

test("the build job uploads an artifact only when the caller sets a path", () => {
  const upload = workflow.jobs.build.steps.at(-1);
  expect(upload).toMatchObject({
    if: "inputs.artifact-path != ''",
    uses: expect.stringMatching(/^actions\/upload-artifact@/),
    with: {
      name: "${{ inputs.artifact-name }}", path: "${{ inputs.artifact-path }}", "if-no-files-found": "error",
    },
  });
});

test("the workflow passes each input of the actions and uses each of its own inputs", () => {
  const passed = (id: string, step: number) => Object.keys(workflow.jobs[id].steps[step].with);
  expect(passed("test", 1)).toEqual(Object.keys(setup.inputs));
  // The Node.js version is only for the scripts of this repository.
  expect(passed("crap", 3)).toEqual(Object.keys(crap.inputs).filter((name) => name !== "node-version"));
  const jobs = JSON.stringify(workflow.jobs);
  for (const name of Object.keys(workflow.on.workflow_call.inputs)) expect(jobs).toContain(`inputs.${name}`);
});

test("the actions have the same defaults as the workflow", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const { inputs } of [setup, crap]) {
    for (const [name, value] of Object.entries(defaults(inputs))) {
      if (name in shared) expect([name, value]).toEqual([name, String(shared[name])]);
    }
  }
});

test("the pinned tool versions are the defaults of the workflow", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const name of ["cargo-llvm-cov", "cargo-crap"]) {
    expect(read("src/tools.ts")).toMatch(new RegExp(`"${name}": \\{\\s+version: "${shared[`${name}-version`]}"`));
  }
});

const RUSTUP = '#!/bin/sh\necho "${RUSTUP_TOOLCHAIN:-project} $*"\n[ "$1" != "$FAIL" ]\n';

function install(env: Record<string, string>) {
  const root = makeRepo({ "bin/rustup": RUSTUP, env: "" });
  const result = runScript("install-rust.sh", [], {
    RUSTUP_TOOLCHAIN: "", FAIL: "", RUST_TOOLCHAIN: "", RUST_TARGETS: "", ...env,
    PATH: `${root}/bin:${process.env.PATH}`, GITHUB_ENV: join(root, "env"),
  }, root);
  return { ...result, env: readFileSync(join(root, "env"), "utf8") };
}

test("the setup script installs the toolchain, and later steps use it", () => {
  expect(install({ RUST_TOOLCHAIN: "1.101.0", RUST_TARGETS: " a-b\n c-d " })).toEqual({
    status: 0,
    output: "1.101.0 toolchain install 1.101.0 --profile minimal --no-self-update\n"
      + "1.101.0 component add rustfmt clippy llvm-tools\n1.101.0 target add a-b c-d\n",
    env: "RUSTUP_TOOLCHAIN=1.101.0\n",
  });
});

test("an empty toolchain selects the toolchain of the project", () => {
  expect(install({})).toEqual({
    status: 0,
    output: "project toolchain install --profile minimal --no-self-update\nproject component add rustfmt clippy llvm-tools\n",
    env: "",
  });
});

test.each(["1.101.0\nstable", "stable\r", "--help"])("setup rejects the invalid toolchain %j", (toolchain) => {
  expect(install({ RUST_TOOLCHAIN: toolchain })).toMatchObject({ status: 2, env: "" });
});

test("a target cannot be a rustup option", () => {
  expect(install({ RUST_TARGETS: "a-b --help" })).toMatchObject({ status: 2, env: "" });
});

test("setup does not publish the toolchain after a failed command", () => {
  expect(install({ FAIL: "component", RUST_TOOLCHAIN: "1.101.0", RUST_TARGETS: "a" })).toMatchObject({
    status: 1, output: expect.not.stringContaining("target add"), env: "",
  });
});

test("the self-test calls the workflow with the defaults, and with a threshold of 4 and an artifact", () => {
  const { jobs } = load(".github/workflows/selftest-rust.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/rust-ci.yml");
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/rust" });
  expect(calls[1].with).toMatchObject({ "crap-threshold": 4, "artifact-path": expect.stringContaining("fixtures/rust/") });
  expect(jobs.artifact.needs).toBe("custom");
  const download = jobs.artifact.steps.find((step: any) => step.uses?.startsWith("actions/download-artifact@"));
  expect(download.with.name).toBe(calls[1].with["artifact-name"]);
  for (const call of calls) expect(existsSync(join(repoRoot, call.with["working-directory"]))).toBe(true);
});
