import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { addPin, restoreManifest } from "../src/crap/blood-pin.ts";
import { makeRepo, repoRoot, run } from "./helpers.ts";

afterEach(() => vi.unstubAllEnvs());

const load = (path: string) => parse(readFileSync(join(repoRoot, path), "utf8"));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/blood-ci.yml");
const setup = load("blood/setup/action.yml");
const crap = load("blood/crap/action.yml");

test("the workflow has the specified inputs, and all are optional", () => {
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
    "crap-threshold": 6,
    "crap-coverage-file": "",
    "crap4blood-version": "",
    "run-lint": true,
    "run-build": true,
    "run-crap": true,
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": 20,
  });
  for (const input of Object.values<{ required?: boolean }>(inputs)) expect(input.required ?? false).toBe(false);
  expect(workflow.permissions).toEqual({ contents: "read" });
});

test("each job sets up Blood, runs the extra setup and then its command", () => {
  expect(Object.keys(workflow.jobs)).toEqual(["check", "lint", "test", "build", "crap"]);
  for (const [id, job] of Object.entries<any>(workflow.jobs)) {
    const [checkout, install, extra, main] = job.steps;
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    expect(install.uses).toBe("$/blood/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    if (id === "crap") expect(main.uses).toBe("$/blood/crap");
    else expect(main.env.COMMAND).toBe(`\${{ inputs.${id}-command }}`);
    expect(job.if).toBe(["check", "test"].includes(id) ? undefined : `inputs.run-${id}`);
  }
});

test("the workflow passes each input of the actions and uses each of its own inputs", () => {
  const passed = (id: string, step: number) => Object.keys(workflow.jobs[id].steps[step].with);
  expect(passed("test", 1)).toEqual(Object.keys(setup.inputs));
  expect(passed("crap", 3)).toEqual(Object.keys(crap.inputs));
  const jobs = JSON.stringify(workflow.jobs);
  for (const name of Object.keys(workflow.on.workflow_call.inputs)) expect(jobs).toContain(`inputs.${name}`);
});

test("the actions have the same defaults as the workflow", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const { inputs } of [setup, crap]) {
    for (const [name, value] of Object.entries(defaults(inputs))) expect([name, value]).toEqual([name, String(shared[name])]);
  }
});

const gate = crap.runs.steps.find((step: any) => step.uses?.startsWith("tomiwu/crap4blood@"));

test("the CRAP action calls crap4blood with the threshold, and a breach fails the step", () => {
  expect(gate.with).toEqual({
    version: "${{ inputs.crap4blood-version }}",
    path: "${{ inputs.working-directory }}",
    lcov: "${{ inputs.crap-coverage-file }}",
    threshold: "${{ inputs.crap-threshold }}",
  });
});

test("the CRAP action adds the version before crap4blood and always restores the manifest", () => {
  const [, pin, check, restore] = crap.runs.steps;
  expect(pin).toMatchObject({ id: "pin", run: expect.stringMatching(/blood-pin\.ts" add "\$PROJECT"$/), env: { PROJECT: "${{ inputs.working-directory }}" } });
  expect(check).toBe(gate);
  expect(restore).toMatchObject({
    if: "always() && steps.pin.outputs.manifest != ''",
    run: expect.stringMatching(/blood-pin\.ts" restore "\$MANIFEST"$/),
    env: { MANIFEST: "${{ steps.pin.outputs.manifest }}" },
  });
});

test("the local gate has the crap4blood version of the pinned Action", () => {
  const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
  const version = /tomiwu\/crap4blood@[0-9a-f]{40} # v(\S+)/.exec(read("blood/crap/action.yml"))?.[1];
  expect(read("src/tools.ts")).toMatch(new RegExp(`crap4blood: \\{\\s+version: "${version}"`));
});

const VERSION = "blood 0.0.31 (#0123abcd, store vintage #1)";

function project(files: Record<string, string>, version = VERSION) {
  const root = makeRepo({
    "app/x": "", "tmp/x": "", output: "", ...files, "bin/blood": `#!/bin/sh\n[ "\${PWD##*/}" = app ] && echo "${version}"\n`,
  });
  vi.stubEnv("PATH", `${root}/bin:${process.env.PATH}`);
  const text = (name: string) => existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8") : undefined;
  return { root, text, options: { root, temp: join(root, "tmp") } };
}

// The Action reads the Blood version only from a manifest in the root of the repository.
const manifests: [string, Record<string, string>, string, string][] = [
  ["no manifest", {}, "package.blood", 'Package { toolchain: "0.0.31"\n}\n'],
  ["a package without a pin", { "package.blood": "// {\nPackage {\n    // toolchain: old\n}\n" }, "package.blood",
    '// {\nPackage { toolchain: "0.0.31"\n\n    // toolchain: old\n}\n'],
  ["a workspace without a pin", { "workspace.blood": "Workspace {\n}\n", "package.blood": 'Package { toolchain: "0.0.30" }\n' },
    "workspace.blood", 'Workspace { toolchain: "0.0.31"\n\n}\n'],
];

test.each(manifests)("with %s in the root, the installed version is there only during the check", (_, files, name, expected) => {
  const { text, options } = project(files);
  expect(addPin(options, "app")).toBe(name);
  expect(text(name)).toBe(expected);
  restoreManifest(options, name);
  expect(text(name)).toBe(files[name]);
});

test("the script of the action adds and restores the manifest", () => {
  const { root, text } = project({});
  const script = join(repoRoot, "src/crap/blood-pin.ts");
  const env = { RUNNER_TEMP: join(root, "tmp"), GITHUB_OUTPUT: join(root, "output") };
  expect(run("node", [script, "add", "app"], env, root)).toEqual({ status: 0, output: "" });
  expect(text("output")).toBe("manifest=package.blood\n");
  expect(run("node", [script, "restore", "package.blood"], env, root)).toEqual({ status: 0, output: "" });
  expect(text("package.blood")).toBeUndefined();
});

test("a manifest with the installed version does not change", () => {
  const manifest = 'Package {\n    toolchain: "0.0.31"\n}\n';
  const { text, options } = project({ "package.blood": manifest });
  expect(addPin(options, "app")).toBeUndefined();
  expect(text("package.blood")).toBe(manifest);
});

test("a manifest with a different version gets the installed version during the check", () => {
  const manifest = 'Package {\n    toolchain: "0.0.30"\n}\n';
  const { text, options } = project({ "package.blood": manifest });
  expect(addPin(options, "app")).toBe("package.blood");
  expect(text("package.blood")).toBe('Package {\n    toolchain: "0.0.31"\n}\n');
  restoreManifest(options, "package.blood");
  expect(text("package.blood")).toBe(manifest);
});

test("an unknown version is an error, and there is no manifest", () => {
  const { text, options } = project({}, "other");
  expect(() => addPin(options, "app")).toThrow("gives no version: other");
  expect(text("package.blood")).toBeUndefined();
});

test.each([
  ["both tools", ["clang", "ld.lld"], ""],
  ["no lld", ["clang"], "apt-get update\napt-get install -y --no-install-recommends clang lld\n"],
])("with %s on Linux, the setup installs only what is missing", (_, tools, output) => {
  const stub = (text: string) => `#!/bin/bash\n${text}\n`;
  const root = makeRepo({
    "bin/uname": stub("echo Linux"), "bin/sudo": stub('"$@"'), "bin/apt-get": stub('echo "apt-get $*"'),
    ...Object.fromEntries(tools.map((tool) => [`bin/${tool}`, stub(":")])),
  });
  const bash = execFileSync("which", ["bash"], { encoding: "utf8" }).trim();
  expect(run(bash, [join(repoRoot, "scripts/install-clang.sh")], { PATH: join(root, "bin") })).toEqual({ status: 0, output });
});

test("the self-test calls the workflow with the defaults and with a threshold of 4, and expects a breach at the limit", () => {
  const { jobs } = load(".github/workflows/selftest-blood.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/blood-ci.yml");
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/blood" });
  expect(calls[1].with).toMatchObject({ "crap-threshold": 4, "blood-version": "0.0.30" });
  for (const call of calls) expect(existsSync(join(repoRoot, call.with["working-directory"]))).toBe(true);
  const gates = jobs.threshold.steps.filter((step: any) => step.uses === "./blood/crap");
  expect(gates.map((step: any) => [step.with["crap-threshold"], step["continue-on-error"] ?? false]))
    .toEqual([[undefined, true], [4, true], [6.01, false]]);
});
