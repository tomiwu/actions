import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { makeRepo, repoRoot, run, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const guide = read("docs/gate-job.md");
const example = read("fixtures/gate/.github/workflows/ci.yml");
const optional = blocks("yaml")[1]!;
const { ci, gate } = parse(example).jobs;
const { jobs, on } = parse(optional);

function blocks(language: string) {
  return Array.from(guide.matchAll(/^```(\w+)\n([\s\S]*?)^```$/gm))
    .flatMap(([, tag, code]) => tag === language ? [code!] : []);
}

function checkWorkflow(root: string) {
  const result = runScript("check-actionlint.sh", [root]);
  expect(result.status, result.output).toBe(0);
  expect(result.output).toContain("1 workflow(s)");
}

test("the local configuration has a setup command and reports only gate", () => {
  const config = JSON.parse(blocks("json")[0]!);
  expect(config.setup).toMatch(/\S/);
  expect(config.checks).toEqual([["gate", "bash scripts/precommit.sh"]]);
});

test("the command to add gate cannot also remove the old checks", () => {
  const commands = blocks("bash");
  expect(commands.map((block) => block.match(/--method [A-Z]+/g))).toEqual([
    ["--method POST"],
    ["--method DELETE"],
  ]);
  expect(commands[0]).toContain("contexts[]=gate");
  expect(commands[1]).not.toContain("contexts[]=gate");
});

test("both caller examples pass actionlint", () => {
  checkWorkflow("fixtures/gate");
  checkWorkflow(makeRepo({ ".github/workflows/ci.yml": optional }));
});

test.each(["docs/gate-job.md", "README.md"])("%s contains the example that the tests check", (path) => {
  expect(read(path)).toContain(`\`\`\`yaml\n${example}\`\`\`\n`);
});

test("README links to the gate document", () => {
  expect(read("README.md")).toContain("(docs/gate-job.md)");
});

test("the callers use the TypeScript workflow with inputs that exist", () => {
  const path = ".github/workflows/typescript-ci.yml";
  const inputs = parse(read(path)).on.workflow_call.inputs;
  for (const job of [ci, jobs.ci, jobs.web]) {
    expect(job.uses).toBe(`tomiwu/actions/${path}@v1`);
    for (const key of Object.keys(job.with ?? {})) expect(inputs).toHaveProperty(key);
  }
});

test("gate always runs and reads the result of each needed job", () => {
  expect(gate.needs).toEqual(["ci"]);
  expect(gate.if).toBe("always()");
  expect(gate.steps).toHaveLength(1);
  expect(gate.steps[0].env).toEqual({ RESULTS: "${{ join(needs.*.result, ' ') }}" });
});

test.each([
  ["success", 0],
  ["success success", 0],
  ["failure", 1],
  ["cancelled", 1],
  ["skipped", 1],
  ["success skipped", 1],
  ["failure success", 1],
  ["", 1],
])("gate with the results %j has exit code %i", (RESULTS, status) => {
  expect(run("bash", ["-e", "-c", gate.steps[0].run], { RESULTS }).status).toBe(status);
});

test("the optional job and gate use the same input", () => {
  expect(on.workflow_dispatch.inputs["skip-web"]).toMatchObject({ type: "boolean", default: false });
  expect(jobs.web.if).toBe("${{ !inputs.skip-web }}");
  expect(jobs.gate.needs).toEqual(["ci", "web"]);
  expect(jobs.gate.if).toBe("always()");
  expect(jobs.gate.steps[0].env).toEqual({
    CI_RESULT: "${{ needs.ci.result }}",
    WEB_RESULT: "${{ needs.web.result }}",
    SKIP_WEB: "${{ inputs.skip-web }}",
  });
});

test.each([
  ["success", "success", "false", 0],
  ["success", "skipped", "true", 0],
  ["success", "skipped", "false", 1],
  ["success", "skipped", "", 1],
  ["success", "failure", "true", 1],
  ["success", "cancelled", "true", 1],
  ["failure", "skipped", "true", 1],
])("ci=%s web=%s skip-web=%s gives exit code %i", (CI_RESULT, WEB_RESULT, SKIP_WEB, status) => {
  const env = { CI_RESULT, WEB_RESULT, SKIP_WEB };
  expect(run("bash", ["-e", "-c", jobs.gate.steps[0].run], env).status).toBe(status);
});
