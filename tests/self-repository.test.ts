import { expect, test } from "vitest";
import { selfToLocal } from "../src/self-repository.ts";

test("only the self-repository paths change, and the length stays the same", () => {
  const text = [
    "      - uses: $/typescript/setup",
    "        uses: '$/typescript/crap' # note",
    "    uses: $/.github/workflows/typescript-ci.yml",
    "      - uses: actions/checkout@v7",
    "        run: echo $/typescript/setup",
  ].join("\n");
  const result = selfToLocal(text, "a.yml");
  expect(result).toHaveLength(text.length);
  expect(result).toBe(text.replaceAll(/(uses: '?)\$/g, "$1."));
});

test.each(["typescript/none", "typescript", "README.md"])("the path %s is not an action or a workflow", (path) => {
  expect(() => selfToLocal(`uses: $/${path}`, "a.yml")).toThrow(`a.yml: $/${path}`);
});
