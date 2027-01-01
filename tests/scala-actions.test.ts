import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { runScalaTask } from "../scripts/run-scala.ts";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const load = (path: string) => parse(read(path));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/scala-ci.yml");
const setup = load("scala/setup/action.yml");
const task = load("scala/run/action.yml");
const crap = load("scala/crap/action.yml");

beforeEach(() => {
  for (const name of ["BUILD_TOOL", "COMMAND", "SCALA_VERSION", "SCALA_CLI_VERSION", "SCALA_CLI_SHA256"]) {
    vi.stubEnv(name, undefined);
  }
});
afterEach(() => vi.unstubAllEnvs());

test("the workflow has the specified inputs, and all are optional", () => {
  const { inputs } = workflow.on.workflow_call;
  expect(defaults(inputs)).toEqual({
    "working-directory": ".",
    "scala-version": "3.10.1",
    "java-version": "25",
    "scala-cli-version": "1.20.0",
    "scala-cli-sha256": "",
    "build-tool": "scala-cli",
    "format-command": "",
    "lint-command": "",
    "test-command": "",
    "coverage-command": "",
    "extra-setup-command": "",
    "extra-command": "",
    "crap-threshold": 6,
    "crap4s-version": "v0.2.1",
    "crap4s-sha256": "",
    "crap-command": "",
    "crap-tasty": "",
    "crap-coverage": "",
    "crap-classpath-file": "",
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
    expect(install.uses).toBe("$/scala/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    expect(main.uses).toBe(id === "crap" ? "$/scala/crap" : "$/scala/run");
    if (id !== "crap") expect(main.with).toMatchObject({ task: id, command: `\${{ inputs.${id}-command }}` });
    expect(job.if).toBe(id === "test" ? undefined : `inputs.run-${id}`);
  }
});

test("the workflow passes each input of the actions and uses each of its own inputs", () => {
  const passed = (id: string, step: number) => Object.keys(workflow.jobs[id].steps[step].with);
  // The Node.js version is only for the scripts of this repository.
  expect(passed("test", 1)).toEqual(Object.keys(setup.inputs).filter((name) => name !== "node-version"));
  expect(passed("test", 3)).toEqual(Object.keys(task.inputs));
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
  expect(setup.runs.steps[0].uses).toMatch(/^actions\/setup-java@/);
  expect(setup.runs.steps[0].with.distribution).toBe("temurin");
});

test("the pinned tool versions are the defaults of the workflow", () => {
  const tools = read("src/tools.ts");
  const shared = defaults(workflow.on.workflow_call.inputs) as Record<string, string>;
  for (const name of ["scala-cli", "crap4s"]) {
    const version = shared[`${name}-version`]!.replace(/^v/, "");
    expect(tools).toMatch(new RegExp(`${name}"?: \\{\\s+version: "${version}"`));
  }
});

const echo = '#!/bin/sh\necho "$(basename "$0") $*"\n';

function runTask(name: string, env: Record<string, string> = {}) {
  const root = makeRepo({ "bin/scala-cli": echo, "bin/sbt": echo, mill: echo });
  return runScript("run-scala.sh", [name], { PATH: `${root}/bin:${process.env.PATH}`, ...env }, root);
}

test.each([
  ["format", {}, "scala-cli fmt --check .\n"],
  ["lint", {}, "scala-cli --power fix --check .\n"],
  ["test", {}, "scala-cli test .\n"],
  ["lint", { SCALA_VERSION: "3.10.1" }, "scala-cli --power fix --check . --scala-version 3.10.1\n"],
  ["test", { BUILD_TOOL: "scala-cli", SCALA_VERSION: "3.10.1" }, "scala-cli test . --scala-version 3.10.1\n"],
  ["format", { BUILD_TOOL: "sbt" }, "sbt -batch ; scalafmtCheckAll; scalafmtSbtCheck\n"],
  ["lint", { BUILD_TOOL: "sbt" }, "sbt -batch scalafixAll --check\n"],
  ["test", { BUILD_TOOL: "sbt", SCALA_VERSION: "3.10.1" }, "sbt -batch test\n"],
  ["format", { BUILD_TOOL: "mill" }, "mill --ticker false mill.scalalib.scalafmt/checkFormatAll\n"],
  ["lint", { BUILD_TOOL: "mill" }, "mill --ticker false __.fix --check\n"],
  ["test", { BUILD_TOOL: "mill" }, "mill --ticker false __.test\n"],
  ["test", { COMMAND: 'echo "$SCALA_VERSION" && echo done', SCALA_VERSION: "3.9.0" }, "3.9.0\ndone\n"],
])("the command of the task %s with %j", (name, env, output) => {
  expect(runTask(name, env)).toEqual({ status: 0, output });
});

test("an unknown task or build tool and a failed command are errors", () => {
  expect(runTask("other")).toMatchObject({ status: 2, output: expect.stringContaining("other") });
  expect(runTask("test", { BUILD_TOOL: "ant" })).toMatchObject({ status: 2, output: expect.stringContaining("ant") });
  expect(runTask("test", { COMMAND: "false | cat; echo no" })).toEqual({ status: 1, output: "" });
});

test("the coverage task of Scala CLI cleans the build and compiles before the tests", () => {
  const root = makeRepo({ "bin/scala-cli": '#!/bin/sh\necho "$*" >> calls.log\necho cp\n', "target/crap/old": "" });
  const env = { PATH: `${root}/bin:${process.env.PATH}`, SCALA_VERSION: "3.10.1" };
  expect(runScript("run-scala.sh", ["coverage"], env, root).status).toBe(0);
  const calls = readFileSync(join(root, "calls.log"), "utf8").trim().split("\n");
  expect(calls.map((call) => call.split(" ")[0])).toEqual(["clean", "compile", "compile", "test"]);
  for (const call of calls.slice(1)) {
    expect(call).toContain(`--scala-version 3.10.1 -O -coverage-out:${root}/target/crap/coverage -O -sourceroot:${root}`);
  }
  expect(readFileSync(join(root, "target/crap/classpath.txt"), "utf8")).toBe("cp\n");
  expect(existsSync(join(root, "target/crap/old"))).toBe(false);
});

test("the coverage task of sbt keeps only the classpath lines", () => {
  const sbt = '#!/bin/sh\necho "$2" > calls.log\nprintf "[info] a\\ncore / Test / fullClasspath\\n/a.jar:/b.jar\\n"\nexit "${STATUS:-0}"\n';
  const root = makeRepo({ "bin/sbt": sbt });
  const env = { PATH: `${root}/bin:${process.env.PATH}`, BUILD_TOOL: "sbt" };
  expect(runScript("run-scala.sh", ["coverage"], env, root).status).toBe(0);
  expect(readFileSync(join(root, "target/crap/classpath.txt"), "utf8")).toBe("/a.jar:/b.jar\n");
  expect(readFileSync(join(root, "calls.log"), "utf8")).toContain(`-coverage-out:${root}/target/crap/coverage`);
  expect(runScript("run-scala.sh", ["coverage"], { ...env, STATUS: "3" }, root).status).toBe(3);
});

test("sbt coverage quotes the project path in the Scala options", () => {
  const root = makeRepo({ "bin/sbt": '#!/bin/sh\necho "$2"\necho /a.jar\n', 'a"b/build.sbt': "" });
  const env = { PATH: `${root}/bin:${process.env.PATH}`, BUILD_TOOL: "sbt" };
  const result = runScript("run-scala.sh", ["coverage"], env, join(root, 'a"b'));
  expect(result.output).toContain(`"-sourceroot:${root}/a\\"b"`);
});

test.each(["mill", "sbt", "scala-cli"])("coverage fails when %s gives no classpath", (tool) => {
  const root = makeRepo({ mill: "#!/bin/sh\necho '[]'\n", "bin/sbt": echo, "bin/scala-cli": "#!/bin/sh\n" });
  const env = { PATH: `${root}/bin:${process.env.PATH}`, BUILD_TOOL: tool };
  expect(runScript("run-scala.sh", ["coverage"], env, root)).toMatchObject({
    status: 2, output: expect.stringContaining("classpath"),
  });
});

test("Mill accepts compact JSON and keeps special characters in paths", async () => {
  const entries = ["$COURSIER/a.jar", '/a"b/classes'];
  const root = makeRepo({
    mill: '#!/bin/sh\n[ "$3" != show ] || cat classpath.json\n',
    "classpath.json": JSON.stringify(entries),
  });
  vi.stubEnv("COURSIER_CACHE", "/a&b");
  const previous = process.cwd();
  try {
    process.chdir(root);
    await runScalaTask("mill", "coverage");
  } finally {
    process.chdir(previous);
  }
  expect(readFileSync(join(root, "target/crap/classpath.txt"), "utf8")).toBe('/a&b/a.jar\n/a"b/classes\n');
});

test("a failed Scala CLI task keeps its exit code", async () => {
  const root = makeRepo({ "scala-cli": "#!/bin/sh\nexit 3\n" });
  vi.stubEnv("PATH", `${root}:${process.env.PATH}`);
  await expect(runScalaTask("scala-cli", "test")).rejects.toMatchObject({ cause: 3 });
});

test("the coverage task of Mill changes the classpath references to paths", () => {
  const entries = [
    "ref:v0:1a2b:/old/classes", "qref:v1:903b::$COURSIER/https/a.jar",
    "ref:v0:c9:c9:$WORKSPACE/a/resources", "ref:v0:d7:f6:$MILL_OUT/a/compile.dest/classes",
  ];
  const json = JSON.stringify({ "a.runClasspath": entries }, null, 2);
  const mill = `#!/bin/sh\necho "$*" >> calls.log\n[ "$3" != show ] || cat classpath.json\n`;
  const root = makeRepo({ mill, "classpath.json": json });
  expect(runScript("run-scala.sh", ["coverage"], { BUILD_TOOL: "mill", COURSIER_CACHE: "/cache" }, root).status).toBe(0);
  expect(readFileSync(join(root, "target/crap/classpath.txt"), "utf8").trim().split("\n")).toEqual([
    "/old/classes", "/cache/https/a.jar", `${root}/a/resources`, `${root}/out/a/compile.dest/classes`,
  ]);
  expect(readFileSync(join(root, "calls.log"), "utf8")).toBe(
    "--ticker false clean\n--ticker false __.test\n--ticker false show __.runClasspath\n");
});

test("the setup script puts the build tool on PATH", () => {
  const root = makeRepo({ "bin/sbt": echo, "bin/scala-cli": "#!/bin/sh\necho 'Scala CLI version: 1.20.0'\n", paths: "" });
  const env = { PATH: `${root}/bin:${process.env.PATH}`, GITHUB_PATH: join(root, "paths") };
  const install = (tool: string) => runScript("install-scala.sh", [], { ...env, BUILD_TOOL: tool });
  for (const tool of ["", "scala-cli", "sbt"]) expect(install(tool)).toEqual({ status: 0, output: `${root}/bin\n` });
  expect(install("mill")).toEqual({ status: 0, output: "" });
  expect(install("ant")).toMatchObject({ status: 2, output: expect.stringContaining("ant") });
  expect(readFileSync(join(root, "paths"), "utf8")).toBe(`${root}/bin\n`.repeat(3));
});

test("the self-test calls the workflow with the defaults, a threshold of 4 and each build tool", () => {
  const { jobs } = load(".github/workflows/selftest-scala.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/scala-ci.yml");
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/scala" });
  expect(calls[1].with["crap-threshold"]).toBe(4);
  expect(calls.slice(2).map((call) => call.with["build-tool"])).toEqual(["sbt", "mill"]);
  for (const call of calls) expect(existsSync(join(repoRoot, call.with["working-directory"]))).toBe(true);
});
