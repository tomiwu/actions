import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

const BLOOD = "anomalyco/blood";
const BLOODWORK = "https://github.com/gothammm/bloodwork";
const TOOLCHAIN = /^(\s*toolchain:\s*")([^"]*)(")/m;
// The GitHub CLI supplies the token, so that it is not in an argument or in the Git configuration.
const CREDENTIALS = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];
const AUTHOR = [
  "-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com",
];

export interface UpdateOptions {
  directory: string;
  /** Manifests with a `toolchain:` pin, with a space or a line break between each file. The first manifest has the current version. */
  manifestFiles: string;
  /** Files with the Blood version or the checksum of a Blood release file. */
  pinFiles: string;
  /** File with the bloodwork commit. Empty = no bloodwork update. */
  bloodworkFile: string;
  extraCommand: string;
  branchPrefix: string;
  base: string;
  /** Workflow to start on the new branch. Empty = none. */
  ciWorkflow: string;
  dryRun: boolean;
}

interface Pins {
  blood: string;
  bloodwork: string;
}

type Files = Map<string, string>;
type Run = (command: string, ...args: string[]) => string;
type Edit = (file: string, edit: (text: string) => string) => void;

export function updateBlood(options: UpdateOptions): string {
  const run: Run = (command, ...args) => execFileSync(command, args, {
    cwd: options.directory, encoding: "utf8", stdio: ["ignore", "pipe", "inherit"],
  }).trim();
  const current = currentPins(options);
  const next = nextPins(current, run);
  const branch = branchName(options.branchPrefix, current, next);
  if (!branch) return "The pins are up to date.";
  const files = changeFiles(options, current, next, run);
  const title = `Update pins: Blood ${next.blood}${next.bloodwork && `, bloodwork ${next.bloodwork}`}`;
  if (options.dryRun) return `dry run: the branch ${branch} changes ${[...files.keys()].join(", ")}. ${title}`;
  return findPullRequest(branch, run) ?? publish(options, { branch, title, files }, run);
}

function list(text: string): string[] {
  return text.match(/\S+/g) ?? [];
}

function read(directory: string, file: string): string {
  return readFileSync(join(directory, file), "utf8");
}

function currentPins({ directory, manifestFiles, bloodworkFile }: UpdateOptions): Pins {
  const [manifest] = list(manifestFiles);
  if (!manifest) throw new Error("Set manifest-files to one or more files.");
  const blood = TOOLCHAIN.exec(read(directory, manifest))?.[2];
  if (!blood) throw new Error(`${manifest} has no toolchain pin.`);
  if (!bloodworkFile) return { blood, bloodwork: "" };
  const commits = new Set(read(directory, bloodworkFile).match(/\b[0-9a-f]{40}\b/g));
  if (commits.size !== 1) throw new Error(`${bloodworkFile} must have one commit SHA. It has ${commits.size}.`);
  return { blood, bloodwork: [...commits][0]! };
}

function nextPins(current: Pins, run: Run): Pins {
  const tag = run("gh", "release", "view", "--repo", BLOOD, "--json", "tagName", "--jq", ".tagName");
  const latest = tag.replace(/^v/, "");
  const blood = compareVersions(latest, current.blood) > 0 ? latest : current.blood;
  if (!current.bloodwork) return { blood, bloodwork: "" };
  const bloodwork = run("git", "ls-remote", BLOODWORK, "HEAD").split("\t")[0]!;
  if (!/^[0-9a-f]{40}$/.test(bloodwork)) throw new Error("The newest bloodwork commit is not available.");
  return { blood, bloodwork };
}

function compareVersions(a: string, b: string): number {
  const [left, right] = [a, b].map((version) => {
    if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`"${version}" is not a Blood version.`);
    return version.split(".").map(Number);
  }) as [number[], number[]];
  const index = left.findIndex((part, position) => part !== right[position]);
  return index < 0 ? 0 : left[index]! - right[index]!;
}

function branchName(prefix: string, current: Pins, next: Pins): string | undefined {
  const bloodwork = next.bloodwork === current.bloodwork ? "" : `-bloodwork-${next.bloodwork.slice(0, 7)}`;
  return next.blood === current.blood && !bloodwork ? undefined : `${prefix}${next.blood}${bloodwork}`;
}

function changeFiles(options: UpdateOptions, current: Pins, next: Pins, run: Run): Files {
  const { directory, bloodworkFile } = options;
  const files: Files = new Map();
  // More than one change can apply to the same file.
  const change: Edit = (file, edit) => files.set(file, edit(files.get(file) ?? read(directory, file)));
  if (next.blood !== current.blood) changeBlood(options, current.blood, next.blood, change, run);
  if (next.bloodwork !== current.bloodwork) change(bloodworkFile, (text) => text.replaceAll(current.bloodwork, next.bloodwork));
  return files;
}

function changeBlood({ manifestFiles, pinFiles }: UpdateOptions, from: string, to: string, change: Edit, run: Run) {
  for (const file of list(manifestFiles)) change(file, (text) => changeManifest(file, text, to));
  const pinned = list(pinFiles);
  const sums = pinned.length > 0 ? checksums(from, to, run) : [];
  for (const file of pinned) change(file, (text) => changePins(file, text, from, to, sums));
}

function changeManifest(file: string, text: string, version: string): string {
  if (!TOOLCHAIN.test(text)) throw new Error(`${file} has no toolchain pin.`);
  return text.replace(TOOLCHAIN, `$1${version}$3`);
}

interface Checksum {
  name: string;
  old: string;
  /** It is undefined when the new release does not have the file. */
  new: string | undefined;
}

function checksums(from: string, to: string, run: Run): Checksum[] {
  const load = (version: string) => new Map(
    run("gh", "release", "download", `v${version}`, "--repo", BLOOD, "--pattern", "SHA256SUMS.txt", "--output", "-")
      .split("\n").map((line) => /^([0-9a-f]{64}) [ *](.+)$/.exec(line)).filter((match) => match !== null)
      .map(([, sum, name]) => [name!, sum!]),
  );
  const [before, after] = [load(from), load(to)];
  return [...before].map(([file, old]) => {
    const name = file.replace(from, to);
    return { name, old, new: after.get(name) };
  });
}

function changePins(file: string, text: string, from: string, to: string, sums: Checksum[]): string {
  // 10.0.30, 0.0.301 and 0.0.30.1 are not the version 0.0.30.
  const version = new RegExp(`(?<![\\d.])${from.replaceAll(".", "\\.")}(?!\\d|\\.\\d)`, "g");
  let result = text.replace(version, to);
  for (const sum of sums.filter(({ old }) => text.includes(old))) {
    if (!sum.new) throw new Error(`The checksum file of Blood ${to} does not have ${sum.name}.`);
    result = result.replaceAll(sum.old, sum.new);
  }
  if (result === text) throw new Error(`${file} has no pin of Blood ${from}.`);
  return result;
}

interface PullRequest {
  number: number;
  state: string;
  isCrossRepository: boolean;
}

function findPullRequest(branch: string, run: Run): string | undefined {
  const reply = run("gh", "pr", "list", "--head", branch, "--state", "all", "--json", "number,state,isCrossRepository");
  const pull = (JSON.parse(reply) as PullRequest[]).find(({ isCrossRepository }) => !isCrossRepository);
  return pull && `The pull request #${pull.number} for ${branch} exists (${pull.state}). Nothing to do.`;
}

interface Change {
  branch: string;
  title: string;
  files: Files;
}

function publish(options: UpdateOptions, change: Change, run: Run): string {
  const { branch, title } = change;
  // A run that stopped after the push leaves a branch without a pull request.
  if (!run("git", ...CREDENTIALS, "ls-remote", "origin", `refs/heads/${branch}`)) pushBranch(options, change, run);
  // Start CI first. If this fails, the next run tries again, because there is no pull request.
  if (options.ciWorkflow) run("gh", "workflow", "run", options.ciWorkflow, "--ref", branch);
  const body = `${title}\n\nThe reusable workflow update-blood.yml of tomiwu/actions made this pull request.`;
  return run("gh", "pr", "create", "--base", options.base, "--head", branch, "--title", title, "--body", body);
}

function pushBranch({ directory, extraCommand }: UpdateOptions, { branch, title, files }: Change, run: Run) {
  run("git", "switch", "-q", "-c", branch);
  for (const [file, text] of files) writeFileSync(join(directory, file), text);
  if (extraCommand) runExtraCommand(directory, extraCommand);
  run("git", ...AUTHOR, "commit", "-q", "-a", "-m", title);
  run("git", ...CREDENTIALS, "push", "-q", "origin", branch);
}

function runExtraCommand(cwd: string, command: string) {
  const { GH_TOKEN: _, ...env } = process.env;
  const { status } = spawnSync("bash", ["-eo", "pipefail", "-c", command], { cwd, env, stdio: ["ignore", "inherit", "inherit"] });
  if (status !== 0) throw new Error(`The extra command failed with the exit code ${status}.`);
}

if (import.meta.main) {
  const env = process.env;
  try {
    const result = updateBlood({
      directory: ".",
      manifestFiles: env.MANIFEST_FILES!,
      pinFiles: env.PIN_FILES!,
      bloodworkFile: env.BLOODWORK_FILE!,
      extraCommand: env.EXTRA_COMMAND!,
      branchPrefix: env.BRANCH_PREFIX!,
      base: env.BASE_BRANCH!,
      ciWorkflow: env.CI_WORKFLOW!,
      dryRun: env.DRY_RUN !== "false",
    });
    console.log(`::notice::${result}`);
  } catch (error) {
    console.log(`::error::${(error as Error).message}`);
    process.exitCode = 1;
  }
}
