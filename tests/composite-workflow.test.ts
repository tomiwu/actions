import { expect, test } from "vitest";
import { parse } from "yaml";
import { compositeToWorkflow } from "../src/composite-workflow.ts";

test("steps, inputs and outputs of a composite action go into a workflow", () => {
  const workflow = compositeToWorkflow(`
name: Sample
description: Sample action
inputs:
  version: { description: Version, default: "1" }
outputs:
  path: { description: Path, value: "\${{ steps.a.outputs.path }}" }
runs:
  using: composite
  steps:
    - { id: a, run: echo, shell: bash }
`);
  expect(parse(workflow)).toEqual({
    on: { workflow_call: { inputs: { version: { type: "string" } } } },
    jobs: {
      composite: {
        "runs-on": "ubuntu-latest",
        outputs: { path: "${{ steps.a.outputs.path }}" },
        steps: [{ id: "a", run: "echo", shell: "bash" }],
      },
    },
  });
});

// actionlint reports an empty `inputs` or `outputs` section as an error.
test("an action without inputs and outputs gives no empty section", () => {
  const workflow = parse(compositeToWorkflow("runs: { using: composite, steps: [{ run: echo, shell: bash }] }"));
  expect(workflow.on).toEqual({ workflow_call: {} });
  expect(Object.keys(workflow.jobs.composite)).toEqual(["runs-on", "steps"]);
});
