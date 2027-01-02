import { spawnSync } from "node:child_process";
import { appendFileSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { ensureTool, shortSwiftVersion } from "./tools.ts";

/** Supplies the Swift version in SWIFT_VERSION to the next steps. An empty version selects the Swift of the runner. */
export function installSwift(platform: string = process.platform) {
  selectXcode(process.env.XCODE_VERSION);
  const version = process.env.SWIFT_VERSION;
  if (!version || hasVersion("swift", version)) return;
  if (platform === "darwin") {
    throw new Error(`the selected Xcode does not have Swift ${version}. Set swift-version to an empty text, or change xcode-version.`);
  }
  const swift = ensureTool("swift");
  if (!hasVersion(swift, version)) {
    throw new Error(`Swift ${version} does not run. The toolchain is for Ubuntu 24.04. On a different system, install Swift in the runner.`);
  }
  save("GITHUB_PATH", dirname(swift));
}

function selectXcode(version: string | undefined) {
  if (!version) return;
  if (!/^\d+(\.\d+)*$/.test(version)) throw new Error(`invalid Xcode version: ${version}`);
  const directory = join(process.env.XCODE_DIRECTORY || "/Applications", `Xcode_${version}.app/Contents/Developer`);
  if (!existsSync(directory)) throw new Error(`there is no Xcode ${version} in the runner`);
  process.env.DEVELOPER_DIR = directory;
  save("GITHUB_ENV", `DEVELOPER_DIR=${directory}`);
}

function hasVersion(command: string, version: string): boolean {
  const { stdout } = spawnSync(command, ["--version"], { encoding: "utf8" });
  return stdout?.includes(`Swift version ${shortSwiftVersion(version)} (`) ?? false;
}

function save(variable: string, line: string) {
  const file = process.env[variable];
  if (file) appendFileSync(file, `${line}\n`);
}

if (import.meta.main) {
  try {
    installSwift();
  } catch (error) {
    console.error(`install-swift: ${(error as Error).message}`);
    process.exitCode = 2;
  }
}
