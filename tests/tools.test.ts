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

function tarGz(file: string, root: string) {
  return execFileSync("tar", ["-cz", "-C", root, file.slice(root.length + 1)]);
}

test.each([
  ["crap4s", "CRAP4S", "v0.3.0", "crap4s", (file: string) => readFileSync(file)],
  ["scala-cli", "SCALA_CLI", "1.19.0", "scala-cli", (file: string) => gzipSync(readFileSync(file))],
  ["cargo-llvm-cov", "CARGO_LLVM_COV", "0.9.3", "cargo-llvm-cov", tarGz],
  ["cargo-crap", "CARGO_CRAP", "0.12.0", "cargo-crap", tarGz],
  ["crap4blood", "CRAP4BLOOD", "0.2.0", "crap4blood", tarGz],
  ["sbt", "SBT", "1.12.0", "sbt/bin/sbt", tarGz],
  ["ktlint", "KTLINT", "1.8.0", "ktlint", (file: string) => readFileSync(file)],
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
  const tag = name === "ktlint" ? version : `v${version.replace("v", "")}`;
  expect(readFileSync(join(root, "url"), "utf8")).toContain(`/releases/download/${tag}/${name}`);
  unlinkSync(archive);
  expect(ensureTool(name)).toBe(path);
});

const CURL = '#!/bin/sh\nfor url; do :; done\necho "$url" > "$URL_FILE"\nwhile [ "$1" != "-o" ]; do shift; done\nprintf data > "$2"\n';

function dataTool(name: string, files: Record<string, string>) {
  const root = makeRepo({ "bin/curl": CURL, ...files });
  vi.stubEnv("URL_FILE", join(root, "url"));
  vi.stubEnv("PATH", `${root}/bin:${process.env.PATH}`);
  vi.stubEnv("TOOLS_DIR", join(root, "tools"));
  vi.stubEnv(`${name.toUpperCase()}_SHA256`, createHash("sha256").update("data").digest("hex"));
  return { path: ensureTool(name), url: readFileSync(join(root, "url"), "utf8").trim() };
}

test("detekt is a JAR file that starts as a command", () => {
  const java = '#!/bin/sh\n[ "$3" = --version ] && echo 1.23.8 && exit\necho "$1 $(tail -n 1 "$2") $3"\n';
  const { path, url } = dataTool("detekt", { "bin/java": java });
  expect(url).toMatch(/\/v1\.23\.8\/detekt-cli-1\.23\.8-all\.jar$/);
  expect(execFileSync(path, ["--parallel"], { encoding: "utf8" })).toBe("-jar data --parallel\n");
  unlinkSync(process.env.URL_FILE!);
  expect(ensureTool("detekt")).toBe(path);
});

test("Lizard is a Python package, and the command on PATH cannot replace it", () => {
  vi.stubEnv("LIZARD_SHA256", undefined);
  const { path, url } = dataTool("lizard", { "bin/lizard": "#!/bin/sh\necho 1.26.3\n" });
  expect(url).toBe("https://files.pythonhosted.org/packages/py2.py3/l/lizard/lizard-1.26.3-py2.py3-none-any.whl");
  expect(readFileSync(path, "utf8")).toBe("data");
  writeFileSync(path, "broken");
  expect(readFileSync(ensureTool("lizard"), "utf8")).toBe("data");
});

const fakeCurl = '#!/bin/sh\nfor url; do :; done\necho "$url" > "$URL_FILE"\nwhile [ "$1" != "-o" ]; do shift; done\ncp "$ARCHIVE" "$2"\n';

test("SwiftLint comes from a zip file", () => {
  const root = makeRepo({ "bin/curl": fakeCurl, swiftlint: "#!/bin/sh\necho 0.65.0\n", LICENSE: "sample" });
  const archive = join(root, "sample.zip");
  execFileSync("python3", ["-m", "zipfile", "-c", archive, "swiftlint", "LICENSE"], { cwd: root });
  vi.stubEnv("ARCHIVE", archive);
  vi.stubEnv("URL_FILE", join(root, "url"));
  vi.stubEnv("PATH", `${root}/bin:${process.env.PATH}`);
  vi.stubEnv("TOOLS_DIR", join(root, "tools"));
  vi.stubEnv("SWIFTLINT_VERSION", "0.65.0");
  vi.stubEnv("SWIFTLINT_SHA256", createHash("sha256").update(readFileSync(archive)).digest("hex"));
  const path = ensureTool("swiftlint");
  expect(execFileSync(path, { encoding: "utf8" })).toBe("0.65.0\n");
  expect(readFileSync(join(root, "url"), "utf8")).toMatch(/\/realm\/SwiftLint\/releases\/download\/0\.65\.0\/[a-z_0-9]+\.zip$/m);
  unlinkSync(archive);
  expect(ensureTool("swiftlint")).toBe(path);
});
