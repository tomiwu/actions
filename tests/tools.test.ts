import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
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
  writeFileSync(path, "#!/bin/sh\necho 'version: 0.11.0'\n");
  expect(execFileSync(ensureTool("shellcheck"), ["--version"], { encoding: "utf8" })).toContain("0.12.0");
  vi.stubEnv("SHELLCHECK_SHA256", "0".repeat(64));
  expect(() => ensureTool("shellcheck")).toThrow("wrong checksum");
  unlinkSync(archive);
  vi.stubEnv("SHELLCHECK_SHA256", checksum);
  expect(ensureTool("shellcheck")).toBe(path);
});

test.each([
  ["crap4s", "CRAP4S", "v0.3.0", "crap4s", (file: string) => readFileSync(file)],
  ["scala-cli", "SCALA_CLI", "1.19.0", "scala-cli", (file: string) => gzipSync(readFileSync(file))],
  ["cargo-llvm-cov", "CARGO_LLVM_COV", "0.9.3", "cargo-llvm-cov", (file: string, root: string) =>
    execFileSync("tar", ["-cz", "-C", root, file.slice(root.length + 1)])],
  ["cargo-crap", "CARGO_CRAP", "0.12.0", "cargo-crap", (file: string, root: string) =>
    execFileSync("tar", ["-cz", "-C", root, file.slice(root.length + 1)])],
  ["sbt", "SBT", "1.12.0", "sbt/bin/sbt", (file: string, root: string) =>
    execFileSync("tar", ["-cz", "-C", root, file.slice(root.length + 1)])],
])("the tool %s comes from a verified release file", (name, prefix, version, member, pack) => {
  const root = makeRepo({
    [member]: `#!/bin/sh\ncase "$*" in *--version) echo "${version.replace("v", "")}" ;; *) echo sample ;; esac\n`,
    "bin/curl": '#!/bin/sh\nfor url; do :; done\necho "$url" > "$URL_FILE"\nwhile [ "$1" != "-o" ]; do shift; done\ncp "$ARCHIVE" "$2"\n',
  });
  const archive = join(root, "release-file");
  writeFileSync(archive, pack(join(root, member), root));
  vi.stubEnv("ARCHIVE", archive);
  vi.stubEnv("URL_FILE", join(root, "url"));
  vi.stubEnv("PATH", `${root}/bin:${process.env.PATH}`);
  vi.stubEnv("TOOLS_DIR", join(root, "tools"));
  vi.stubEnv(`${prefix}_VERSION`, version);
  vi.stubEnv(`${prefix}_SHA256`, "");
  expect(() => ensureTool(name)).toThrow(`set ${prefix}_SHA256 for`);
  vi.stubEnv(`${prefix}_SHA256`, createHash("sha256").update(readFileSync(archive)).digest("hex"));
  const path = ensureTool(name);
  expect(execFileSync(path, { encoding: "utf8" })).toBe("sample\n");
  if (name === "crap4s") {
    writeFileSync(path, "#!/bin/sh\necho broken\n");
    expect(execFileSync(ensureTool(name), { encoding: "utf8" })).toBe("sample\n");
  }
  expect(readFileSync(join(root, "url"), "utf8")).toContain(`/releases/download/v${version.replace("v", "")}/${name}`);
  unlinkSync(archive);
  expect(ensureTool(name)).toBe(path);
});
