import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { afterEach, expect, test, vi } from "vitest";
import { ensureTool } from "../src/tools.ts";
import { makeRepo } from "./helpers.ts";

afterEach(() => vi.unstubAllEnvs());

test("only the exact version on PATH can replace the pinned tool", () => {
  const root = makeRepo({ actionlint: "#!/bin/sh\necho 1.7.12\n" });
  vi.stubEnv("PATH", `${root}:${process.env.PATH}`);
  expect(ensureTool("actionlint")).toBe(join(root, "actionlint"));
  vi.stubEnv("ACTIONLINT_VERSION", "1.7.1");
  expect(() => ensureTool("actionlint")).toThrow("ACTIONLINT_SHA256");
  vi.stubEnv("ACTIONLINT_VERSION", "invalid");
  expect(() => ensureTool("actionlint")).toThrow("version");
  expect(() => ensureTool("unknown")).toThrow("unknown tool");
});

test("only a verified archive can supply a cached binary", () => {
  const root = makeRepo({
    "shellcheck-v0.12.0/shellcheck": "#!/bin/sh\necho 'version: 0.12.0'\n",
    curl: '#!/bin/sh\nwhile [ "$1" != "-o" ]; do shift; done\ncp "$ARCHIVE" "$2"\n',
  });
  const archive = join(root, "sample.tar.gz");
  execFileSync("tar", ["-czf", archive, "-C", root, "shellcheck-v0.12.0"]);
  vi.stubEnv("ARCHIVE", archive);
  vi.stubEnv("PATH", `${root}:${process.env.PATH}`);
  vi.stubEnv("TOOLS_DIR", join(root, "tools"));
  const checksum = createHash("sha256").update(readFileSync(archive)).digest("hex");
  vi.stubEnv("SHELLCHECK_SHA256", checksum);
  const path = ensureTool("shellcheck");
  expect(execFileSync(path, ["--version"], { encoding: "utf8" })).toContain("0.12.0");
  vi.stubEnv("SHELLCHECK_SHA256", "0".repeat(64));
  expect(() => ensureTool("shellcheck")).toThrow("wrong checksum");
  unlinkSync(archive);
  vi.stubEnv("SHELLCHECK_SHA256", checksum);
  expect(ensureTool("shellcheck")).toBe(path);
});
