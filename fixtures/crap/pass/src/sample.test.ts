import { expect, test } from "vitest";
import { belowLimit } from "./sample.ts";

test("covers the unit", () => {
  expect(belowLimit(1)).toBe("positive");
});
