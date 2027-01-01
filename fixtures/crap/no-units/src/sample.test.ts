import { expect, test } from "vitest";
import { answer } from "./sample.ts";

test("reads the constant", () => {
  expect(answer).toBe(42);
});
