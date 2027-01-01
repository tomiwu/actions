import { parse, stringify } from "yaml";

interface CompositeAction {
  inputs?: Record<string, unknown>;
  outputs?: Record<string, { value?: string }>;
  runs: { using: string; steps?: { run?: string; shell?: string }[] };
}

export function compositeToWorkflow(text: string, file = "action.yml"): string {
  const action = parse(text) as CompositeAction;
  if (action.runs.using !== "composite") return "";
  // The workflow format permits a default shell. Composite actions do not.
  if (action.runs.steps?.some((step) => step.run !== undefined && !step.shell)) {
    throw new Error(`${file}: each composite run step needs a shell`);
  }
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

function section<T>(key: string, entries: Record<string, T> | undefined, convert: (value: T) => unknown) {
  const converted = Object.entries(entries ?? {}).map(([name, value]) => [name, convert(value)]);
  return converted.length === 0 ? {} : { [key]: Object.fromEntries(converted) };
}
