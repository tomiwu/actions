import { execFileSync } from "node:child_process";
import { appendFileSync, copyFileSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Options {
  /** Root of the repository. The crap4blood Action reads the Blood version only from a manifest in this directory. */
  root: string;
  /** Directory for the original manifest. */
  temp: string;
}

/** Adds the installed Blood version to the manifest in the root. Returns its name, or nothing if there is a pin. */
export function addPin({ root, temp }: Options, project: string): string | undefined {
  // The Action reads workspace.blood first.
  const name = existsSync(join(root, "workspace.blood")) ? "workspace.blood" : "package.blood";
  const manifest = join(root, name);
  const exists = existsSync(manifest);
  const original = exists ? readFileSync(manifest, "utf8") : "Package {}\n";
  if (/^[^/\n]*\btoolchain\s*:/m.test(original)) return undefined;
  const version = installedVersion(join(root, project));
  rmSync(join(temp, name), { force: true });
  if (exists) copyFileSync(manifest, join(temp, name));
  writeFileSync(manifest, original.replace(/^\w+\s*\{/m, `$& toolchain: "${version}"\n`));
  return name;
}

export function restoreManifest({ root, temp }: Options, name: string) {
  rmSync(join(root, name), { force: true });
  if (existsSync(join(temp, name))) {
    copyFileSync(join(temp, name), join(root, name));
    rmSync(join(temp, name));
  }
}

function installedVersion(directory: string): string {
  const output = execFileSync("blood", ["--version"], { cwd: directory, encoding: "utf8" });
  const version = /^blood (\d+\.\d+\.\d+)\b/.exec(output)?.[1];
  if (!version) throw new Error(`blood --version gives no version: ${output.trim()}`);
  return version;
}

if (import.meta.main) {
  const [command, value = ""] = process.argv.slice(2);
  const options = { root: process.cwd(), temp: process.env.RUNNER_TEMP! };
  if (command === "restore") {
    restoreManifest(options, value);
  } else {
    const name = addPin(options, value);
    if (name) appendFileSync(process.env.GITHUB_OUTPUT!, `manifest=${name}\n`);
  }
}
