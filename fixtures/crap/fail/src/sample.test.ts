import { expect, test } from "vitest";
import { covered } from "./sample.ts";

test("covers one unit only", () => {
  expect(covered()).toBe(1);
});
