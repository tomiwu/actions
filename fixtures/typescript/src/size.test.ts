import { expect, test } from "vitest";
import { size } from "./size.ts";

test.each([[1, "small"], [10, "medium"], [100, "large"]])("the size of %d is %s", (value, expected) => {
  expect(size(value)).toBe(expected);
});
