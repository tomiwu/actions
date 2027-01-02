import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { main } from "../src/python-setup.ts";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const load = (path: string) => parse(read(path));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/python-ci.yml");
const setup = load("python/setup/action.yml");
const crap = load("python/crap/action.yml");

test("the workflow has the specified inputs, and all are optional", () => {
  const { inputs } = workflow.on.workflow_call;
  expect(defaults(inputs)).toEqual({
    "working-directory": ".",
    "python-version": "3.15",
    "package-manager": "uv",
    "install-command": "",
    "format-command": "ruff format --check",
    "lint-command": "ruff check",
    "test-command": "pytest",
    "coverage-command": "pytest --cov",
    "extra-setup-command": "",
    "extra-command": "",
    "crap-threshold": 6,
    "crap-command": "",
    "crap-sources": "",
    "coverage-file": "",
    "uv-version": "0.14.0",
    "uv-sha256": "",
    "radon-version": "6.0.1",
    "radon-sha256": "",
    "run-format": true,
    "run-lint": true,
    "run-crap": true,
    "runs-on": "ubuntu-24.04",
    "timeout-minutes": 20,
  });
  for (const input of Object.values<{ required?: boolean }>(inputs)) expect(input.required ?? false).toBe(false);
  expect(workflow.permissions).toEqual({ contents: "read" });
});

test("each job sets up the tools, runs the extra setup and then its command", () => {
  expect(Object.keys(workflow.jobs)).toEqual(["format", "lint", "test", "crap"]);
  for (const [id, job] of Object.entries<any>(workflow.jobs)) {
    const [checkout, install, extra, main] = job.steps;
    expect(checkout.uses).toMatch(/^actions\/checkout@/);
    expect(install.uses).toBe("$/python/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    if (id === "crap") expect(main.uses).toBe("$/python/crap");
    else expect(main.env.COMMAND).toBe(`\${{ inputs.${id}-command }}`);
    expect(job.if).toBe(id === "test" ? undefined : `inputs.run-${id}`);
  }
});

test("the workflow passes each input of the actions and uses each of its own inputs", () => {
  const passed = (id: string, step: number) => Object.keys(workflow.jobs[id].steps[step].with);
  // The Node.js version is only for the scripts of this repository.
  expect(passed("test", 1)).toEqual(Object.keys(setup.inputs).filter((name) => name !== "node-version"));
  expect(passed("crap", 3)).toEqual(Object.keys(crap.inputs));
  const jobs = JSON.stringify(workflow.jobs);
  for (const name of Object.keys(workflow.on.workflow_call.inputs)) expect(jobs).toContain(`inputs.${name}`);
});

test("the actions have the same defaults as the workflow, and the versions are the pinned versions", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const { inputs } of [setup, crap]) {
    for (const [name, value] of Object.entries(defaults(inputs))) {
      if (name in shared) expect([name, value]).toEqual([name, String(shared[name])]);
    }
  }
  for (const name of ["uv", "radon"]) {
    expect(read("src/tools.ts")).toMatch(new RegExp(`${name}: \\{\\s+version: "${shared[`${name}-version`]}"`));
  }
});

// The sample tools write their arguments to calls.log.
const UV = `#!/bin/sh
case "$*" in
  --version) echo "uv 0.14.0 (sample)" ;;
  "run --no-sync python -c "*) echo "$PWD/environment" ;;
  *) echo "uv $* python=\${UV_PYTHON-none}" >> calls.log ;;
esac
`;
const PYTHON = `#!/bin/sh
echo "python3 $*" >> calls.log
mkdir -p .venv/bin
printf '#!/bin/sh\\necho "pip $*" >> calls.log\\n' > .venv/bin/pip
chmod +x .venv/bin/pip
`;

afterEach(() => vi.unstubAllEnvs());

/** Runs the setup in a new project. Each call starts with the variables of the test process. */
function install(env: Record<string, string>) {
  vi.unstubAllEnvs();
  const root = makeRepo({ "bin/uv": UV, "bin/python3": PYTHON });
  const files = { GITHUB_PATH: join(root, "path"), GITHUB_ENV: join(root, "env") };
  const inputs = { PACKAGE_MANAGER: undefined, INSTALL_COMMAND: undefined, UV_PYTHON: undefined, UV_VERSION: undefined, UV_SHA256: undefined };
  const variables = { ...inputs, PATH: `${root}/bin:${process.env.PATH}`, ...files, ...env };
  for (const [name, value] of Object.entries(variables)) vi.stubEnv(name, value);
  const messages = vi.spyOn(console, "error").mockImplementation(() => {});
  const status = main(root);
  const output = messages.mock.calls.map((args) => args.join(" ")).join("\n");
  messages.mockRestore();
  const text = (name: string) => existsSync(join(root, name)) ? readFileSync(join(root, name), "utf8").replaceAll(root, "ROOT") : "";
  return { status, output, calls: text("calls.log"), path: text("path"), env: text("env") };
}

test("uv installs the locked packages, and the next steps use its environment and its Python", () => {
  expect(install({ UV_PYTHON: "/sample/python" })).toEqual({
    status: 0, output: "", calls: "uv sync --locked python=/sample/python\n",
    path: "ROOT/bin\nROOT/environment/bin\n", env: "UV_PYTHON=/sample/python\n",
  });
  expect(install({ PACKAGE_MANAGER: "", INSTALL_COMMAND: "", UV_PYTHON: "" })).toMatchObject({
    status: 0, calls: "uv sync --locked python=none\n", env: "",
  });
});

test("pip installs the requirements in a virtual environment", () => {
  expect(install({ PACKAGE_MANAGER: "pip", UV_PYTHON: "/sample/python" })).toEqual({
    status: 0, output: "", calls: "python3 -m venv .venv\npip install -r requirements.txt\n", path: "ROOT/.venv/bin\n", env: "",
  });
});

test.each([["uv", "uv", "uv sync --all-groups python=none\n"], ["pip", "pip", "python3 -m venv .venv\npip sync --all-groups\n"]])(
  "the install command replaces the default command of %s", (PACKAGE_MANAGER, tool, calls) => {
    expect(install({ PACKAGE_MANAGER, INSTALL_COMMAND: `${tool} sync --all-groups` })).toMatchObject({ status: 0, calls });
  },
);

test("the setup fails for an unknown package manager and for a failed install", () => {
  for (const PACKAGE_MANAGER of ["conda", "toString"]) {
    expect(install({ PACKAGE_MANAGER })).toMatchObject({ status: 2, output: `install-python: unknown package manager: ${PACKAGE_MANAGER}` });
  }
  for (const PACKAGE_MANAGER of ["uv", "pip"]) {
    expect(install({ PACKAGE_MANAGER, INSTALL_COMMAND: "false | cat" })).toMatchObject({ status: 1, path: "" });
  }
  expect(install({ UV_VERSION: "0.1.0" })).toMatchObject({ status: 2, output: expect.stringContaining("UV_SHA256") });
});

test("the setup script runs outside Actions", () => {
  const root = makeRepo({ "bin/uv": UV, "requirements.txt": "" });
  const env = { PATH: `${root}/bin:${process.env.PATH}`, PACKAGE_MANAGER: "uv", INSTALL_COMMAND: "uv sync" };
  expect(runScript("install-python.sh", [], env, root)).toEqual({ status: 0, output: "" });
  expect(readFileSync(join(root, "calls.log"), "utf8")).toBe("uv sync python=none\n");
  expect(runScript("install-python.sh", [], { PACKAGE_MANAGER: "conda" }, root)).toEqual({
    status: 2, output: "install-python: unknown package manager: conda\n",
  });
});

test("the self-test calls the workflow with the defaults, and with pip and a threshold of 4", () => {
  const { jobs } = load(".github/workflows/selftest-python.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/python-ci.yml");
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/python" });
  expect(calls[1].with).toMatchObject({ "package-manager": "pip", "crap-threshold": 4 });
  for (const call of calls) expect(existsSync(join(repoRoot, call.with["working-directory"]))).toBe(true);
  expect(JSON.stringify(jobs.threshold.steps)).toContain("scripts/selftest-crap-python.sh fixtures/crap/python");
});

test("the sample projects use the specified tool versions", () => {
  const versions = ["coverage==7.18.1", "pytest==9.2.0", "pytest-cov==7.1.0", "ruff==0.17.8"];
  expect(read("fixtures/python/requirements.txt").trim().split("\n")).toEqual(versions);
  for (const version of versions) expect(read("fixtures/python/pyproject.toml")).toContain(`"${version}"`);
  for (const version of read("fixtures/crap/python/requirements.txt").trim().split("\n")) expect(versions).toContain(version);
});
