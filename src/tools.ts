import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { gunzipSync } from "node:zlib";

interface GitHubRelease {
  repo: string;
  /** Name of the release file. A file that is not a .tar.gz, .tgz, .zip or .gz file is the tool itself. */
  file: (version: string, asset: string) => string;
}

interface Download {
  /** Address of the release file, if it is not in a GitHub release with the tag v<version>. */
  url: (version: string, asset: string) => string;
}

type Tool = (GitHubRelease | Download) & {
  version: string;
  /** Path in an archive, if it is not the name of the tool. */
  member?: (version: string, asset: string) => string;
  /** Path of the command, if the member is a directory. */
  command?: string;
  /** Arguments that show the version, if they are not `--version`. */
  versionArgs?: string[];
  /** The release file cannot show its version. Thus only its checksum identifies it. */
  noVersion?: true;
  /** Shell script before the contents of the release file. It makes a JAR file a command. */
  launcher?: string;
  /** Asset name and SHA-256 for each platform. The key `any` is for each platform. */
  assets: Record<string, [string, string]>;
};

/** Address of a pure Python package. Python can import it without an installation. */
function wheel(name: string, tag: string) {
  const directory = `https://files.pythonhosted.org/packages/${tag}/${name[0]}/${name}`;
  return (version: string) => `${directory}/${name}-${version}-${tag}-none-any.whl`;
}

/** Name of a Swift release. It does not show a patch number of 0, for example swift-6.4-RELEASE. */
function swiftRelease(version: string) {
  return `swift-${shortSwiftVersion(version)}-RELEASE`;
}

export function shortSwiftVersion(version: string) {
  return version.replace(/^(\d+\.\d+)\.0$/, "$1");
}

const tools: Record<string, Tool> = {
  actionlint: {
    version: "1.7.12",
    repo: "rhysd/actionlint",
    file: (version, asset) => `actionlint_${version}_${asset}.tar.gz`,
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
    file: (_, asset) => `zizmor-${asset}.tar.gz`,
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
    file: (version, asset) => `shellcheck-v${version}.${asset}.tar.gz`,
    member: (version) => `shellcheck-v${version}/shellcheck`,
    assets: {
      "linux-x64": ["linux.x86_64", "11b3672390576d2dc9d7172d52d51a90f917100b07e0f840a1a96bcc6bc9294e"],
      "linux-arm64": ["linux.aarch64", "67c620344c90f87fe229844d537bc45499c9e6bb93efeb136d0ccf05b6f51aed"],
      "darwin-x64": ["darwin.x86_64", "5d7d970bb3b1f4bbc085bb832931732628969873df9e13678cd0204ab540fc65"],
      "darwin-arm64": ["darwin.aarch64", "c014f7e5f766d68c9ce6f2cd322f8c2b7e531dc7ad7f008b30ec76b6d606a307"],
    },
  },
  "scala-cli": {
    version: "1.20.0",
    repo: "VirtusLab/scala-cli",
    file: (_, asset) => `scala-cli-${asset}.gz`,
    assets: {
      "linux-x64": ["x86_64-pc-linux", "851f337e64168fcb884d747ec44d45ced66b4426ce2b0a1b95c920118e197d29"],
      "linux-arm64": ["aarch64-pc-linux", "ee1dc0737db11ce554d3d409848161dc1f9234e6b340dd3ed115fa2aaa23fa6c"],
      "darwin-x64": ["x86_64-apple-darwin", "c5adaf088cbf785354ce24e43578cb7af06fa75cc906afd186771feb3232e7e7"],
      "darwin-arm64": ["aarch64-apple-darwin", "6719daf5cc13d15eb61e8ffcf024e21618f18428a294d6fa33e0161f4d7eb342"],
    },
  },
  // The launcher gets the sbt version of the project from project/build.properties.
  sbt: {
    version: "1.13.2",
    repo: "sbt/sbt",
    file: (version) => `sbt-${version}.tgz`,
    command: "bin/sbt",
    assets: { any: ["", "074d603e6ffded274e59d90e717de785c6912538b477e84f2443124eecb65025"] },
  },
  crap4s: {
    version: "0.2.1",
    repo: "tomiwu/crap4s",
    file: () => "crap4s",
    noVersion: true,
    assets: { any: ["", "fe76324a67769c41b1eefad17a6fb969559e7ee4280e41bc2cbfa3514756dd19"] },
  },
  crap4blood: {
    version: "0.1.0",
    repo: "tomiwu/crap4blood",
    file: (version, asset) => `crap4blood-v${version}-${asset}.tar.gz`,
    assets: {
      "linux-x64": ["linux-x86_64", "df2d6a74b85541d02368658779951e1f95de88373f65c1dc45f65cc9296c7ca4"],
      "darwin-arm64": ["macos-arm64", "a1e434b74df90cfd35572584a911a872939b558cee6f04686deadc14e750be1b"],
    },
  },
  "cargo-llvm-cov": {
    version: "0.9.4",
    repo: "taiki-e/cargo-llvm-cov",
    file: (_, asset) => `cargo-llvm-cov-${asset}.tar.gz`,
    versionArgs: ["llvm-cov", "--version"],
    assets: {
      "linux-x64": ["x86_64-unknown-linux-gnu", "d01fe75620737e7319bedcee93cd3a44d312ed0c0702cff6d4ea3e1a1f98b482"],
      "linux-arm64": ["aarch64-unknown-linux-gnu", "ec696360f94e7fca7ab941f4ac234edb5e6172c3132eff7fd6458b240f8d22b9"],
      "darwin-x64": ["x86_64-apple-darwin", "00bd9128d1212c7643f7a9251313999f38d4ffa0dc1de309b8a83e92b7c54683"],
      "darwin-arm64": ["aarch64-apple-darwin", "9e913b05b0c9760dd1149be824af3f57aa2f5123d546f6a15f200bd24f48ae21"],
    },
  },
  "cargo-crap": {
    version: "0.13.0",
    repo: "minikin/cargo-crap",
    file: (_, asset) => `cargo-crap-${asset}.tar.gz`,
    assets: {
      "linux-x64": ["x86_64-unknown-linux-gnu", "e49221715a5c3e30455cd5f979679ebafa07a84632e6b01bb3f7af7efe113412"],
      "linux-arm64": ["aarch64-unknown-linux-gnu", "19439e4edd41dcbba327d5d20f9b68166049dcd0967bc312d576b1c4760e79b9"],
      "darwin-x64": ["x86_64-apple-darwin", "7921eeb94f86766b161c9a72b8aad3fcd9aa445258c254ad8fdcec76d9391121"],
      "darwin-arm64": ["aarch64-apple-darwin", "fc5e84b1724c21c3e119a3fa490387c4ac4b9f7cf15c6469c49d09415a3fada4"],
    },
  },
  ktlint: {
    version: "2.0.0",
    url: (version) => `https://github.com/pinterest/ktlint/releases/download/${version}/ktlint`,
    assets: { any: ["", "863fb449dff3d682a28eef9d00efec86e7da80228a413a11d235eda7472478e5"] },
  },
  detekt: {
    version: "1.23.8",
    repo: "detekt/detekt",
    file: (version) => `detekt-cli-${version}-all.jar`,
    launcher: '#!/bin/sh\nexec java -jar "$0" "$@"\n',
    assets: { any: ["", "2ce2ff952e150baf28a29cda70a363b0340b3e81a55f43e51ec5edffc3d066c1"] },
  },
  // The toolchain is a directory. The files are only for Ubuntu 24.04.
  swift: {
    version: "6.4.4",
    url: (version, asset) => {
      const release = swiftRelease(version);
      return `https://download.swift.org/${release.toLowerCase()}/${asset.replace(".", "")}/${release}/${release}-${asset}.tar.gz`;
    },
    member: (version, asset) => `${swiftRelease(version)}-${asset}`,
    command: "usr/bin/swift",
    assets: {
      "linux-x64": ["ubuntu24.04", "d43c5cd756284117b617ffc7a2bfa262073c2777eb13c26ef5f2fc68b6e28ef6"],
      "linux-arm64": ["ubuntu24.04-aarch64", "7c3c966b31d94e26f526cf47d930b2915f7c1019e1090a84051b02eae689c211"],
    },
  },
  swiftlint: {
    version: "0.65.1",
    url: (version, asset) => `https://github.com/realm/SwiftLint/releases/download/${version}/${asset}.zip`,
    assets: {
      "linux-x64": ["swiftlint_linux_amd64", "caeed6f4a679c35539ffaf124f6c4ab4a8416917f7d8796279dc52b74026059d"],
      "linux-arm64": ["swiftlint_linux_arm64", "9ffa52f478e6d8eb485d37d14715ffac90abc81c58f3370d598bf75be05605f8"],
      "darwin-x64": ["portable_swiftlint", "c1e429b0599cf1b516f369a2d9ec04eaf0e436f3c12b637df8851fa52ff694d0"],
      "darwin-arm64": ["portable_swiftlint", "c1e429b0599cf1b516f369a2d9ec04eaf0e436f3c12b637df8851fa52ff694d0"],
    },
  },
  lizard: {
    version: "1.26.3",
    url: wheel("lizard", "py2.py3"),
    noVersion: true,
    assets: { any: ["", "70aaf5ea26969ca4c293686977c34049fa08661331792c77f69c30276b14d1bb"] },
  },
  // Lizard imports this package.
  pygments: {
    version: "2.21.1",
    url: wheel("pygments", "py3"),
    noVersion: true,
    assets: { any: ["", "25abec17e464ad42ce80606a0f2f9d9097c59868e168ec41f28620c1d74f15e6"] },
  },
  // The directory contains uv and uvx.
  uv: {
    version: "0.14.0",
    url: (version, asset) => `https://github.com/astral-sh/uv/releases/download/${version}/uv-${asset}.tar.gz`,
    member: (_, asset) => `uv-${asset}`,
    command: "uv",
    assets: {
      "linux-x64": ["x86_64-unknown-linux-gnu", "5ef099434875a9c9178db4c6d058b829f9b0619aaf9258ee38dec848acc216b9"],
      "linux-arm64": ["aarch64-unknown-linux-gnu", "8c02faed8eca1fba99194a9ee56c4795ff78d894bb28559cc2898257d7a88fef"],
      "darwin-x64": ["x86_64-apple-darwin", "07fdb9ee2c47f75a690aa112499a47795d16f4d4c6003e1fb039d129a7f75f45"],
      "darwin-arm64": ["aarch64-apple-darwin", "9f29a3f22aff771cb5695eb5e3f77e359177e6d09ea0278b0aa3928ec6b63fb1"],
    },
  },
  // The CRAP script imports only the part of Radon that needs no other packages.
  radon: {
    version: "6.0.1",
    url: wheel("radon", "py2.py3"),
    noVersion: true,
    assets: { any: ["", "632cc032364a6f8bb1010a2f6a12d0f14bc7e5ede76585ef29dc0cecf4cd8859"] },
  },
};

function hasVersion(path: string, { tool, version }: { tool: Tool; version: string }): boolean {
  if (tool.noVersion) return false;
  const result = spawnSync(path, tool.versionArgs ?? ["--version"], { encoding: "utf8" });
  return result.status === 0 && /^(?:version: |(?:uv|zizmor|cargo-llvm-cov|cargo-crap|crap4blood|ktlint version) |Scala CLI version: )?(\d+\.\d+\.\d+)(?: \(.*\))?$/m.exec(result.stdout)?.[1] === version;
}

function settings(name: string) {
  if (!Object.hasOwn(tools, name)) throw new Error(`unknown tool: ${name}`);
  const tool = tools[name]!;
  const prefix = name.toUpperCase().replaceAll("-", "_");
  const version = (process.env[`${prefix}_VERSION`] || tool.version).replace(/^v/, "");
  const checksum = process.env[`${prefix}_SHA256`];
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`invalid ${name} version`);
  const dir = process.env.TOOLS_DIR || resolve(import.meta.dirname, "../.tools");
  return { tool, prefix, version, checksum, dir };
}

function platformAsset(name: string, { assets }: Tool): [string, string] {
  const platform = `${process.platform}-${process.arch}`;
  const asset = assets[platform] ?? assets.any;
  if (!asset) throw new Error(`no ${name} release for ${platform}`);
  return asset;
}

function release(name: string, { tool, prefix, version, checksum }: ReturnType<typeof settings>) {
  const [asset, pinned] = platformAsset(name, tool);
  const expected = checksum || (version === tool.version ? pinned : "");
  if (!/^[a-f0-9]{64}$/.test(expected)) throw new Error(`set ${prefix}_SHA256 for ${version}`);
  return { url: releaseUrl(tool, version, asset), expected, member: tool.member?.(version, asset) ?? name };
}

function releaseUrl(tool: Tool, version: string, asset: string): string {
  if ("url" in tool) return tool.url(version, asset);
  return `https://github.com/${tool.repo}/releases/download/v${version}/${tool.file(version, asset)}`;
}

export function ensureTool(name: string): string {
  const options = settings(name);
  const { tool, checksum } = options;
  if (!checksum && hasVersion(name, options)) return execFileSync("which", [name], { encoding: "utf8" }).trim();
  const { url, expected, member } = release(name, options);
  const target = resolve(options.dir, `${name}-${options.version}`, expected, name);
  if (!cached(target, options, expected)) download(url, expected, member, target, tool.launcher);
  return join(target, tool.command ?? "");
}

function cached(target: string, options: ReturnType<typeof settings>, expected: string) {
  if (!existsSync(target)) return false;
  const { command, noVersion } = options.tool;
  if (command) return existsSync(join(target, command));
  return noVersion ? sha256(target) === expected : hasVersion(target, options);
}

function sha256(file: string) {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

function download(url: string, expected: string, member: string, target: string, launcher = "") {
  mkdirSync(dirname(target), { recursive: true });
  const tmp = mkdtempSync(join(dirname(target), "download-"));
  try {
    const file = join(tmp, "release-file");
    execFileSync("curl", ["-fsSL", "--retry", "3", "-o", file, url]);
    const actual = sha256(file);
    if (actual !== expected) throw new Error(`wrong checksum for ${url}: ${actual}`);
    if (launcher) writeFileSync(file, Buffer.concat([Buffer.from(launcher), readFileSync(file)]));
    renameSync(unpack(url, file, member, tmp), target);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

function unpack(url: string, file: string, member: string, directory: string): string {
  if (/\.(tar\.gz|tgz)$/.test(url)) {
    execFileSync("tar", ["-xzf", file, "-C", directory, member]);
    return join(directory, member);
  }
  if (url.endsWith(".zip")) {
    execFileSync("unzip", ["-q", file, member, "-d", directory]);
    return join(directory, member);
  }
  if (url.endsWith(".gz")) writeFileSync(file, gunzipSync(readFileSync(file)));
  chmodSync(file, 0o755);
  return file;
}

if (import.meta.main) {
  try {
    console.log(ensureTool(process.argv[2]!));
  } catch (error) {
    console.error(`ensure-tool: ${(error as Error).message}`);
    process.exitCode = 2;
  }
}
