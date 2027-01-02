import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { parse } from "yaml";
import { installSwift } from "../src/swift-setup.ts";
import { makeRepo, repoRoot, runScript } from "./helpers.ts";

afterEach(() => vi.unstubAllEnvs());

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const load = (path: string) => parse(read(path));
const defaults = (inputs: Record<string, { default: unknown }>) =>
  Object.fromEntries(Object.entries(inputs).map(([name, input]) => [name, input.default]));

const workflow = load(".github/workflows/swift-ci.yml");
const setup = load("swift/setup/action.yml");
const task = load("swift/run/action.yml");
const crap = load("swift/crap/action.yml");

test("the workflow has the specified inputs, and all are optional", () => {
  const { inputs } = workflow.on.workflow_call;
  expect(defaults(inputs)).toEqual({
    "working-directory": ".",
    "swift-version": "6.4.4",
    "swift-sha256": "",
    "xcode-version": "",
    "format-command": "swift format lint --strict --recursive --parallel .",
    "lint-command": "swiftlint lint --strict",
    "build-command": "swift build",
    "test-command": "swift test",
    "coverage-command": "swift test --enable-code-coverage",
    "extra-setup-command": "",
    "extra-command": "",
    "crap-threshold": 6,
    "crap-command": "",
    "crap-report": "",
    "crap-sources": "",
    "swiftlint-version": "0.65.1",
    "swiftlint-sha256": "",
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
    expect(install.uses).toBe("$/swift/setup");
    expect(extra.env.COMMAND).toBe("${{ inputs.extra-setup-command }}");
    if (id === "crap") expect(main.uses).toBe("$/swift/crap");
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

test("the actions have the same defaults as the workflow, and the versions are the pinned versions", () => {
  const shared = defaults(workflow.on.workflow_call.inputs);
  for (const { inputs } of [setup, task, crap]) {
    for (const [name, value] of Object.entries(defaults(inputs))) {
      if (name in shared) expect([name, value]).toEqual([name, String(shared[name])]);
    }
  }
  for (const name of ["swift", "swiftlint", "lizard"]) {
    expect(read("src/tools.ts")).toMatch(new RegExp(`${name}: \\{\\s+version: "${shared[`${name}-version`]}"`));
  }
});

function runCommand(command: string, env: Record<string, string> = {}) {
  const swiftlint = '#!/bin/sh\n[ "$1" = --version ] && echo 0.65.1 && exit\necho "swiftlint $*"\n';
  const root = makeRepo({ "bin/swiftlint": swiftlint });
  return runScript("run-swift.sh", [command], { PATH: `${root}/bin:${process.env.PATH}`, ...env }, root);
}

test("a command can use the pinned SwiftLint, and only such a command installs it", () => {
  expect(runCommand("echo a && swiftlint lint --strict")).toEqual({ status: 0, output: "a\nswiftlint lint --strict\n" });
  const env = { SWIFTLINT_VERSION: "0.1.0" };
  expect(runCommand("echo swiftlint", env)).toEqual({ status: 0, output: "swiftlint\n" });
  expect(runCommand("swiftlint", env)).toMatchObject({ status: 2, output: expect.stringContaining("SWIFTLINT_SHA256") });
});

const swift = (text: string) => `#!/bin/sh\necho "${text}"\n`;

/** Makes a runner with the given Swift on PATH and a download with a Swift toolchain. */
function runner(onPath: string, env: Record<string, string>, downloaded = "Swift version 6.3 (swift-6.3-RELEASE)") {
  const members = ["ubuntu24.04", "ubuntu24.04-aarch64"].map((platform) => `swift-6.3-RELEASE-${platform}`);
  const root = makeRepo({
    "bin/swift": swift(onPath),
    "bin/curl": '#!/bin/sh\nfor url; do :; done\necho "$url" > "$URL_FILE"\nwhile [ "$1" != "-o" ]; do shift; done\ncp "$ARCHIVE" "$2"\n',
    ...Object.fromEntries(members.map((member) => [`${member}/usr/bin/swift`, swift(downloaded)])),
  });
  const archive = join(root, "swift.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", root, ...members]);
  const all = {
    PATH: `${root}/bin:${process.env.PATH}`, ARCHIVE: archive, URL_FILE: join(root, "url"), TOOLS_DIR: join(root, "tools"),
    GITHUB_PATH: join(root, "path"), GITHUB_ENV: join(root, "env"), XCODE_DIRECTORY: join(root, "Applications"),
    SWIFT_VERSION: "", SWIFT_SHA256: "", XCODE_VERSION: "", DEVELOPER_DIR: "", ...env,
  };
  for (const [name, value] of Object.entries(all)) vi.stubEnv(name, value);
  return { root, checksum: createHash("sha256").update(readFileSync(archive)).digest("hex") };
}

test.each([
  ["no version", "", "linux"],
  ["the version of the runner", "6.4.4", "linux"],
  ["the version of the selected Xcode", "6.4.4", "darwin"],
])("the setup keeps the Swift of the runner with %s", (_name, version, platform) => {
  const { root } = runner("Apple Swift version 6.4.4 (swiftlang-6.4.4)", { SWIFT_VERSION: version });
  installSwift(platform);
  expect(existsSync(join(root, "path"))).toBe(false);
});

test("the setup installs a different version from a verified file, and the next steps use it", () => {
  const { root, checksum } = runner("Swift version 6.4.4 (swift-6.4.4-RELEASE)", { SWIFT_VERSION: "6.3.0" });
  expect(() => installSwift("linux")).toThrow("set SWIFT_SHA256 for 6.3.0");
  vi.stubEnv("SWIFT_SHA256", checksum);
  installSwift("linux");
  const directory = readFileSync(join(root, "path"), "utf8").trim();
  expect(execFileSync(join(directory, "swift"), { encoding: "utf8" })).toContain("Swift version 6.3 ");
  expect(readFileSync(join(root, "url"), "utf8")).toMatch(
    /^https:\/\/download\.swift\.org\/swift-6\.3-release\/ubuntu2404(-aarch64)?\/swift-6\.3-RELEASE\/swift-6\.3-RELEASE-ubuntu24\.04\1\.tar\.gz$/m,
  );
});

test("the setup fails when the installed toolchain does not run", () => {
  const { checksum } = runner("no", { SWIFT_VERSION: "6.3.0" }, "libncurses.so.6 is missing");
  vi.stubEnv("SWIFT_SHA256", checksum);
  expect(() => installSwift("linux")).toThrow("Ubuntu 24.04");
});

test("the setup does not install a toolchain on macOS", () => {
  runner("Apple Swift version 6.3.1 (swiftlang-6.3.1)", { SWIFT_VERSION: "6.4.4" });
  expect(() => installSwift("darwin")).toThrow("xcode-version");
});

test("the setup selects an Xcode version", () => {
  const { root } = runner("Apple Swift version 6.3.1 (swiftlang-6.3.1)", { XCODE_VERSION: "26.5" });
  expect(() => installSwift("darwin")).toThrow("there is no Xcode 26.5");
  const applications = makeRepo({ "Xcode_26.5.app/Contents/Developer/sample": "" });
  vi.stubEnv("XCODE_DIRECTORY", applications);
  installSwift("darwin");
  const directory = `${applications}/Xcode_26.5.app/Contents/Developer`;
  expect(process.env.DEVELOPER_DIR).toBe(directory);
  expect(readFileSync(join(root, "env"), "utf8")).toBe(`DEVELOPER_DIR=${directory}\n`);
});

test.each(["../26", "26 5", "-v"])("the setup refuses the Xcode version %j", (version) => {
  runner("no", { XCODE_VERSION: version });
  expect(() => installSwift("darwin")).toThrow("invalid Xcode version");
});

test("the setup script shows its error", () => {
  const { root } = runner("Swift version 6.4.4 (swift-6.4.4-RELEASE)", {});
  const env = { PATH: `${root}/bin:${process.env.PATH}`, SWIFT_VERSION: "six" };
  expect(runScript("install-swift.sh", [], env)).toMatchObject({ status: 2, output: expect.stringContaining("install-swift: invalid swift version") });
  expect(runScript("install-swift.sh", [], { ...env, SWIFT_VERSION: "6.4.4" })).toMatchObject({ status: 0 });
});

test("the self-test calls the workflow with the defaults, with a threshold of 4 and with Xcode", () => {
  const { jobs } = load(".github/workflows/selftest-swift.yml");
  const calls = Object.values<any>(jobs).filter((job) => job.uses === "./.github/workflows/swift-ci.yml");
  expect(calls[0].with).toEqual({ "working-directory": "fixtures/swift" });
  expect(calls[1].with).toMatchObject({ "crap-threshold": 4 });
  expect(calls[2].with).toMatchObject({ "runs-on": "macos-latest", "swift-version": "", "crap-report": expect.stringContaining(".xcresult") });
  for (const call of calls) expect(existsSync(join(repoRoot, call.with["working-directory"]))).toBe(true);
});
