import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

interface Tool {
  version: string;
  repo: string;
  archive: (version: string, asset: string) => string;
  assets: Record<string, [string, string]>;
}

const tools: Record<string, Tool> = {
  actionlint: {
    version: "1.7.12",
    repo: "rhysd/actionlint",
    archive: (version, asset) => `actionlint_${version}_${asset}`,
    assets: {
      "linux-x64": ["linux_amd64", "8aca8db96f1b94770f1b0d72b6dddcb1ebb8123cb3712530b08cc387b349a3d8"],
      "linux-arm64": ["linux_arm64", "325e971b6ba9bfa504672e29be93c24981eeb1c07576d730e9f7c8805afff0c6"],
      "darwin-x64": ["darwin_amd64", "5b44c3bc2255115c9b69e30efc0fecdf498fdb63c5d58e17084fd5f16324c644"],
      "darwin-arm64": ["darwin_arm64", "aba9ced2dee8d27fecca3dc7feb1a7f9a52caefa1eb46f3271ea66b6e0e6953f"],
    },
  },
  zizmor: {
    version: "1.34.0",
    repo: "zizmorcore/zizmor",
    archive: (_, asset) => `zizmor-${asset}`,
    assets: {
      "linux-x64": ["x86_64-unknown-linux-gnu", "00033f081cb32597a3b65c1eb127d463fa2ea3a568ff3f0c0a0b7eeb4c0fed50"],
      "linux-arm64": ["aarch64-unknown-linux-gnu", "c150b694fae62a0e7f543dfac0ddb3d2662a2016d3948e5fb7c15ac28212f75f"],
      "darwin-x64": ["x86_64-apple-darwin", "ac98b6446bc3bf7d47f977414ffb2f4a61f870bfcd6dc264a859f96b958923e0"],
      "darwin-arm64": ["aarch64-apple-darwin", "11900d0d5422481b8991367e94ae4951f351060948e3ba8cd5d7436c6bc8ae0d"],
    },
  },
  shellcheck: {
    version: "0.12.0",
    repo: "koalaman/shellcheck",
    archive: (version, asset) => `shellcheck-v${version}.${asset}`,
    assets: {
      "linux-x64": ["linux.x86_64", "11b3672390576d2dc9d7172d52d51a90f917100b07e0f840a1a96bcc6bc9294e"],
      "linux-arm64": ["linux.aarch64", "67c620344c90f87fe229844d537bc45499c9e6bb93efeb136d0ccf05b6f51aed"],
      "darwin-x64": ["darwin.x86_64", "5d7d970bb3b1f4bbc085bb832931732628969873df9e13678cd0204ab540fc65"],
      "darwin-arm64": ["darwin.aarch64", "c014f7e5f766d68c9ce6f2cd322f8c2b7e531dc7ad7f008b30ec76b6d606a307"],
    },
  },
};

function hasVersion(path: string, version: string): boolean {
  const result = spawnSync(path, ["--version"], { encoding: "utf8" });
  return result.status === 0 && /^(?:version: |zizmor )?(\d+\.\d+\.\d+)$/m.exec(result.stdout)?.[1] === version;
}

function settings(name: string) {
  if (!Object.hasOwn(tools, name)) throw new Error(`unknown tool: ${name}`);
  const tool = tools[name]!;
  const prefix = name.toUpperCase();
  const version = process.env[`${prefix}_VERSION`] || tool.version;
  const checksum = process.env[`${prefix}_SHA256`];
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`invalid ${name} version`);
  const dir = process.env.TOOLS_DIR || resolve(import.meta.dirname, "../.tools");
  return { tool, version, checksum, dir };
}

function release(name: string, tool: Tool, version: string, checksum?: string) {
  const platform = `${process.platform}-${process.arch}`;
  const asset = tool.assets[platform];
  if (!asset) throw new Error(`no ${name} release for ${platform}`);
  const expected = checksum || (version === tool.version ? asset[1] : "");
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error(`set ${name.toUpperCase()}_SHA256 for ${version}`);
  const archive = tool.archive(version, asset[0]);
  const url = `https://github.com/${tool.repo}/releases/download/v${version}/${archive}.tar.gz`;
  return { url, expected };
}

export function ensureTool(name: string): string {
  const { tool, version, checksum, dir } = settings(name);
  if (!checksum && hasVersion(name, version)) return execFileSync("which", [name], { encoding: "utf8" }).trim();
  const { url, expected } = release(name, tool, version, checksum);
  const binary = resolve(dir, `${name}-${version}`, expected, name);
  if (hasVersion(binary, version)) return binary;
  const member = name === "shellcheck" ? `shellcheck-v${version}/shellcheck` : name;
  download(url, expected, member, binary);
  return binary;
}

function download(url: string, expected: string, member: string, binary: string) {
  const target = dirname(binary);
  mkdirSync(target, { recursive: true });
  const tmp = mkdtempSync(join(target, "download-"));
  try {
    const archive = join(tmp, "archive.tar.gz");
    execFileSync("curl", ["-fsSL", "--retry", "3", "-o", archive, url]);
    const actual = createHash("sha256").update(readFileSync(archive)).digest("hex");
    if (actual !== expected) throw new Error(`wrong checksum for ${url}: ${actual}`);
    execFileSync("tar", ["-xzf", archive, "-C", tmp, member]);
    renameSync(join(tmp, member), binary);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

if (import.meta.main) {
  try {
    console.log(ensureTool(process.argv[2]!));
  } catch (error) {
    console.error(`ensure-tool: ${(error as Error).message}`);
    process.exitCode = 2;
  }
}
