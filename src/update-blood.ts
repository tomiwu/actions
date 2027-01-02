import { execFileSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

interface Options {
  root: string;
  /** Files with pins, with a space between each file. */
  files: string;
  /** Git URL for the new branch. */
  remote: string;
  repository: string;
  base: string;
  runUrl: string;
  branchPrefix: string;
  /** Workflows to start on the new branch, with a space between each file name. */
  ciWorkflows: string;
  bloodRepository: string;
  bloodworkRepository: string;
  dryRun: boolean;
}

interface Release {
  tag_name: string;
  assets: { name: string; digest?: string | null }[];
}

interface Pins {
  blood: string;
  /** Commit of bloodwork, if a file has this pin. */
  bloodwork?: string;
}

interface Plan {
  texts: Map<string, string>;
  branch: string;
  title: string;
}

type Gh = (...args: string[]) => string;

const VERSION = String.raw`(\d+\.\d+\.\d+)(?![\w-]|\.\d)`;
const BLOOD_PIN = new RegExp(String.raw`(\btoolchain\s*:\s*"|\bsetup-blood@v?|\bblood[-_]version\s*[:=]\s*["']?)${VERSION}`, "gi");
const BLOOD_TEXT = new RegExp(String.raw`(\bblood v?)${VERSION}`, "gi");
const BLOODWORK_PIN = /(\b(?:BLOODWORK_)?COMMIT=["']?)([0-9a-f]{40})\b/g;
const CHECKSUM = /\b[0-9a-f]{64}\b/g;
const BOT = ["-c", "user.name=github-actions[bot]", "-c", "user.email=41898282+github-actions[bot]@users.noreply.github.com"];

export function updateBlood(options: Options, gh: Gh): string {
  const plan = makePlan(options, gh);
  if (!plan) return "The pins are up to date.";
  if (options.dryRun) return `dry run: ${plan.title}`;
  const pull = openPull(options, plan, gh);
  if (pull) return `The pull request #${pull} for ${plan.branch} is open.`;
  // A failed run can leave a branch without a pull request.
  if (git(options.root, "ls-remote", options.remote, `refs/heads/${plan.branch}`) === "") pushBranch(options, plan);
  return `${plan.title}: ${createPull(options, plan, gh)}`;
}

function makePlan(options: Options, gh: Gh): Plan | undefined {
  const texts = readFiles(options);
  const current = currentPins(texts, options.files);
  const release = latestRelease(options, gh);
  const next = {
    blood: newest(release.version, current.blood),
    bloodwork: current.bloodwork && latestCommit(options, gh),
  };
  const sameBlood = next.blood === current.blood;
  if (sameBlood && next.bloodwork === current.bloodwork) return undefined;
  const checksums = sameBlood ? undefined : newChecksums(options, current.blood, release, gh);
  const changed = [...texts].map(([file, text]): [string, string] => {
    const replaced = replacePins(text, current, next);
    return [file, checksums ? replaceChecksums(file, replaced, checksums) : replaced];
  });
  return { texts: new Map(changed), ...names(options, current, next) };
}

function names({ branchPrefix }: Options, current: Pins, { blood, bloodwork }: Pins) {
  const commit = bloodwork === current.bloodwork ? undefined : bloodwork?.slice(0, 7);
  return {
    branch: `${branchPrefix}${blood}${commit ? `-bloodwork-${commit}` : ""}`,
    title: `Update pins: Blood ${blood}${commit ? `, bloodwork ${commit}` : ""}`,
  };
}

function currentPins(texts: Map<string, string>, files: string): Pins {
  const blood = onlyPin(texts, BLOOD_PIN);
  if (!blood) throw new Error(`There is no Blood pin in ${files}.`);
  return { blood, bloodwork: onlyPin(texts, BLOODWORK_PIN) };
}

function replacePins(text: string, current: Pins, { blood, bloodwork }: Pins): string {
  return text.replace(BLOOD_PIN, `$1${blood}`)
    // A text can name an older version, for example in a history.
    .replace(BLOOD_TEXT, (all, before, version) => (version === current.blood ? `${before}${blood}` : all))
    .replace(BLOODWORK_PIN, `$1${bloodwork}`);
}

function openPull({ repository }: Options, { branch }: Plan, gh: Gh): number | undefined {
  const list = gh("pr", "list", "--repo", repository, "--head", branch, "--state", "open", "--json", "number");
  return (JSON.parse(list) as { number: number }[])[0]?.number;
}

function createPull({ repository, base, runUrl, ciWorkflows }: Options, { branch, title }: Plan, gh: Gh): string {
  const url = gh(
    "pr", "create", "--repo", repository, "--base", base, "--head", branch, "--title", title,
    "--body", `${title}.\n\nThe workflow run ${runUrl} made this pull request and started CI on the branch.`,
  ).trim();
  // GitHub starts no workflow for a push or a pull request from GITHUB_TOKEN.
  for (const workflow of words(ciWorkflows)) gh("workflow", "run", workflow, "--repo", repository, "--ref", branch);
  return url;
}

function words(list: string): string[] {
  return list.split(/\s+/).filter(Boolean);
}

function readFiles({ root, files }: Options): Map<string, string> {
  const names = words(files);
  if (names.length === 0) throw new Error("Set update-files to the files with the pins.");
  const missing = names.filter((name) => !existsSync(join(root, name)));
  if (missing.length > 0) throw new Error(`These files do not exist: ${missing.join(", ")}.`);
  return new Map(names.map((name) => [name, readFileSync(join(root, name), "utf8")]));
}

function onlyPin(texts: Map<string, string>, pattern: RegExp): string | undefined {
  const pins = [...new Set([...texts.values()].flatMap((text) => [...text.matchAll(pattern)].map((match) => match[2]!)))];
  if (pins.length > 1) throw new Error(`The files have different pins: ${pins.join(", ")}.`);
  return pins[0];
}

function latestRelease({ bloodRepository }: Options, gh: Gh) {
  const release = JSON.parse(gh("api", `repos/${bloodRepository}/releases/latest`)) as Release;
  const version = release.tag_name.replace(/^v/, "");
  if (!/^\d+\.\d+\.\d+$/.test(version)) throw new Error(`The release tag ${release.tag_name} is not vX.Y.Z.`);
  return { version, checksums: releaseChecksums(release, version) };
}

function latestCommit({ bloodworkRepository }: Options, gh: Gh): string {
  const { sha } = JSON.parse(gh("api", `repos/${bloodworkRepository}/commits/HEAD`)) as { sha: string };
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new Error(`The bloodwork commit ${sha} is not valid.`);
  return sha;
}

function newest(version: string, current: string): string {
  return version.localeCompare(current, "en", { numeric: true }) > 0 ? version : current;
}

/** SHA-256 of each release file. The key is the file name without the version. */
function releaseChecksums({ assets }: Release, version: string): Map<string, string> {
  return new Map(assets.flatMap(({ name, digest }) =>
    digest?.startsWith("sha256:") ? [[name.replace(version, ""), digest.slice("sha256:".length)]] : []));
}

/** The new checksum for each old checksum. */
function newChecksums({ bloodRepository }: Options, old: string, latest: ReturnType<typeof latestRelease>, gh: Gh) {
  const release = JSON.parse(gh("api", `repos/${bloodRepository}/releases/tags/v${old}`)) as Release;
  return new Map([...releaseChecksums(release, old)].map(([name, checksum]) => [checksum, latest.checksums.get(name)]));
}

function replaceChecksums(file: string, text: string, checksums: Map<string, string | undefined>): string {
  return text.replace(/^.*$/gm, (line) => line.replace(CHECKSUM, (checksum) => {
    // A file can also have checksums of other tools.
    if (!checksums.has(checksum) && !/\bBLOOD_SHA256/i.test(line)) return checksum;
    const next = checksums.get(checksum);
    if (!next) throw new Error(`There is no new checksum for ${checksum} in ${file}.`);
    return next;
  }));
}

function pushBranch({ root, remote }: Options, { texts, branch, title }: Plan) {
  for (const [file, text] of texts) writeFileSync(join(root, file), text);
  git(root, "switch", "-q", "-c", branch);
  git(root, ...BOT, "commit", "-q", "-m", title, "--", ...texts.keys());
  git(root, "push", "-q", remote, `HEAD:refs/heads/${branch}`);
}

function git(root: string, ...args: string[]): string {
  // The checkout does not keep the token. gh reads it from GH_TOKEN.
  const credentials = ["-c", "credential.helper=", "-c", "credential.helper=!gh auth git-credential"];
  return execFileSync("git", ["-C", root, ...credentials, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] });
}

if (import.meta.main) {
  const env = process.env;
  const server = `${env.GITHUB_SERVER_URL}/${env.GITHUB_REPOSITORY}`;
  try {
    const message = updateBlood({
      root: process.cwd(),
      files: env.UPDATE_FILES!,
      remote: `${server}.git`,
      repository: env.GITHUB_REPOSITORY!,
      base: env.BASE!,
      runUrl: `${server}/actions/runs/${env.GITHUB_RUN_ID}`,
      branchPrefix: env.BRANCH_PREFIX!,
      ciWorkflows: env.CI_WORKFLOWS!,
      bloodRepository: env.BLOOD_REPOSITORY!,
      bloodworkRepository: env.BLOODWORK_REPOSITORY!,
      dryRun: env.DRY_RUN !== "false",
    }, (...args) => execFileSync("gh", args, { encoding: "utf8", maxBuffer: 2 ** 28, stdio: ["ignore", "pipe", "inherit"] }));
    console.log(`::notice::${message}`);
  } catch (error) {
    console.log(`::error::${(error as Error).message.replaceAll("\n", " ")}`);
    process.exitCode = 1;
  }
}
