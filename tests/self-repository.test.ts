import { expect, test } from "vitest";
import { selfToLocal } from "../src/self-repository.ts";

test("only the self-repository paths change, and the length stays the same", () => {
  const text = [
    "jobs:",
    "  sample:",
    "    steps:",
    "      - uses: $/typescript/setup",
    "      - uses: '$/typescript/crap' # note",
    "      - uses: actions/checkout@v7",
    "      - run: echo $/typescript/setup",
    "  other:",
    "    uses: $/.github/workflows/typescript-ci.yml",
  ].join("\n");
  const result = selfToLocal(text, "a.yml");
  expect(result).toHaveLength(text.length);
  expect(result).toBe(text.replaceAll(/(uses: '?)\$/g, "$1."));
});

test("an inline step changes, but a line of a shell script does not", () => {
  const text = [
    "steps:",
    "  - { uses: $/typescript/setup }",
    "  - run: |",
    "      uses: $/not-an-action",
  ].join("\n");
  expect(selfToLocal(text, "a.yml")).toBe(text.replace("$/typescript/setup", "./typescript/setup"));
});

test.each(["typescript/none", "typescript", "README.md", "typescript/setup/action.yml"])("the path %s is not an action or a workflow", (path) => {
  expect(() => selfToLocal(`uses: $/${path}`, "a.yml")).toThrow(`a.yml: $/${path}`);
});
