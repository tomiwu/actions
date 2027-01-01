import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    // A test can download a pinned tool or start a second vitest process.
    testTimeout: 180_000,
  },
});
