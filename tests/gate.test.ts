import { readFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "vitest";
import { parse } from "yaml";
import { repoRoot, run, runScript } from "./helpers.ts";

const read = (path: string) => readFileSync(join(repoRoot, path), "utf8");
const example = read("fixtures/gate/.github/workflows/ci.yml");
const { ci, gate } = parse(example).jobs;

test("the example caller passes actionlint", () => {
  const result = runScript("check-actionlint.sh", ["fixtures/gate"]);
  expect(result.output).toContain("1 workflow(s)");
  expect(result.status).toBe(0);
});

test.each(["docs/gate-job.md", "README.md"])("%s contains the example that the tests check", (path) => {
  expect(read(path)).toContain(`\`\`\`yaml\n${example}\`\`\`\n`);
});

test("README links to the gate document", () => {
  expect(read("README.md")).toContain("(docs/gate-job.md)");
});

// actionlint does not read a workflow of a different repository.
test("the example calls a workflow of this repository with inputs that exist", () => {
  const [, path] = ci.uses.match(/^tomiwu\/actions\/(.+)@v1$/);
  expect(Object.keys(parse(read(path)).on.workflow_call.inputs)).toEqual(expect.arrayContaining(Object.keys(ci.with)));
});

test("gate runs always and reads the result of each needed job", () => {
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
