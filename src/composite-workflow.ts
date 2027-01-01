// actionlint reads only workflows. This module writes the steps of a composite action as a workflow.
import { parse, stringify } from "yaml";

interface CompositeAction {
  inputs?: Record<string, unknown>;
  outputs?: Record<string, { value?: string }>;
  runs: { steps?: unknown[] };
}

/** Keeps the inputs, the outputs and the steps, so that actionlint can check each expression and each script. */
export function compositeToWorkflow(text: string): string {
  const action = parse(text) as CompositeAction;
  return stringify({
    on: { workflow_call: section("inputs", action.inputs, () => ({ type: "string" })) },
    jobs: {
      composite: {
        "runs-on": "ubuntu-latest",
        ...section("outputs", action.outputs, (output) => output.value),
        steps: action.runs.steps,
      },
    },
  });
}

// actionlint does not accept an empty section. Thus leave it out.
function section<T>(key: string, entries: Record<string, T> | undefined, convert: (value: T) => unknown) {
  const converted = Object.entries(entries ?? {}).map(([name, value]) => [name, convert(value)]);
  return converted.length === 0 ? {} : { [key]: Object.fromEntries(converted) };
}
