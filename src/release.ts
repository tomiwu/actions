import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { appendFileSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join } from "node:path";

const RELEASE_TAG = /^refs\/tags\/(v\d+\.\d+\.\d+(?:-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?)$/;
const MOVING_TAG = /^refs\/tags\/v\d+(?:\.\d+)?$/;
// GitHub changes other asset names. Then the names in the checksum file are incorrect.
const ASSET_NAME = /^[\w+-](?:[\w.+-]*[\w+-])?$/;

interface Options {
  ref: string;
  repository: string;
  directory: string;
  checksumFile: string;
  draft: boolean;
  prerelease: boolean;
  dryRun: boolean;
}

interface Result {
  message: string;
  checksums: string;
}

export function release(options: Options, gh: (...args: string[]) => void): Result {
  const { ref, directory, dryRun } = options;
  if (!dryRun && MOVING_TAG.test(ref)) return { message: `${ref} is a moving tag. There is no release.`, checksums: "" };
  const tag = dryRun ? "" : releaseTag(ref);
  const files = findFiles(directory, options.checksumFile);
  const checksums = files.map((file) => `${sha256(file)}  ${basename(file)}\n`).join("");
  const checksumPath = join(directory, options.checksumFile);
  writeFileSync(checksumPath, checksums);
  if (dryRun) return { message: `dry run: ${files.length} file(s). There is no release.`, checksums };
  gh(
    "release", "create", tag, "--repo", options.repository, "--verify-tag", "--generate-notes",
    `--draft=${options.draft}`, `--prerelease=${options.prerelease}`, ...files, checksumPath,
  );
  return { message: `release ${tag}: ${files.length} file(s) and ${options.checksumFile}`, checksums };
}

function releaseTag(ref: string): string {
  const tag = RELEASE_TAG.exec(ref)?.[1];
  if (!tag) throw new Error(`The ref ${JSON.stringify(ref)} is not a tag vX.Y.Z or vX.Y.Z-<pre>.`);
  return tag;
}

/** Finds the files in all subdirectories, sorted by file name. A release has no directories. */
function findFiles(directory: string, checksumFile: string): string[] {
  const entries = existsSync(directory) ? readdirSync(directory, { recursive: true, withFileTypes: true }) : [];
  const files = entries.filter((entry) => entry.isFile());
  if (files.length === 0) throw new Error("There is no artifact file for the release.");
  checkNames([...files.map((file) => file.name), checksumFile]);
  files.sort((a, b) => (a.name < b.name ? -1 : 1));
  return files.map((file) => join(file.parentPath, file.name));
}

function checkNames(names: string[]) {
  const seen = new Set<string>();
  for (const name of names) {
    if (!ASSET_NAME.test(name)) throw new Error(`GitHub does not keep the file name ${JSON.stringify(name)} in a release.`);
    if (seen.has(name)) throw new Error(`The file name ${name} occurs more than one time.`);
    seen.add(name);
  }
}

function sha256(file: string): string {
  return createHash("sha256").update(readFileSync(file)).digest("hex");
}

if (import.meta.main) {
  const env = process.env;
  try {
    const { message, checksums } = release({
      ref: env.GITHUB_REF!,
      repository: env.GITHUB_REPOSITORY!,
      directory: env.ASSETS!,
      checksumFile: env.CHECKSUM_FILE!,
      draft: env.DRAFT === "true",
      prerelease: env.PRERELEASE === "true",
      dryRun: env.DRY_RUN === "true",
    }, (...args) => execFileSync("gh", args, { stdio: ["ignore", "inherit", "inherit"] }));
    console.log(`${checksums}::notice::${message}`);
    if (env.GITHUB_OUTPUT) {
      appendFileSync(env.GITHUB_OUTPUT, `checksums<<END_OF_CHECKSUMS\n${checksums}END_OF_CHECKSUMS\n`);
    }
  } catch (error) {
    console.log(`::error::${(error as Error).message}`);
    process.exitCode = 1;
  }
}
