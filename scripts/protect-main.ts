import { execFileSync } from "node:child_process";
import { parseArgs } from "node:util";
import { parse } from "yaml";

const OPTIONS = {
  repo: { type: "string" },
  checks: { type: "string" },
  branch: { type: "string", default: "main" },
  workflow: { type: "string", default: ".github/workflows/ci.yml" },
  "dry-run": { type: "boolean", default: false },
  "keep-existing": { type: "boolean", default: false },
} as const;

const MISSING_SCOPE =
  'Missing scope: "Administration" with read and write access (fine-grained token) or "repo" (classic token).';

type Gh = (args: string[], input?: string) => string;

export function protectMain(args: string[], gh: Gh): string {
  const { values } = parseArgs({ args, options: OPTIONS });
  const { branch, workflow, "keep-existing": keepExisting } = values;
  if (!branch) throw new Error("--branch must have a name.");
  const repo = repositoryName(values.repo, gh);
  const checks = splitChecks(values.checks ?? defaultChecks(repo));
  if (values["dry-run"]) return dryRun(checks, keepExisting);
  return protect({ repo, branch, workflow, checks, keepExisting }, gh);
}

interface Settings {
  repo: string;
  branch: string;
  workflow: string;
  checks: string[];
  keepExisting: boolean;
}

function protect({ repo, branch, workflow, checks, keepExisting }: Settings, gh: Gh): string {
  const ref = encodeURIComponent(branch);
  if (workflow) checkJobs(readWorkflow(repo, ref, workflow, gh), checks);
  const existing = keepExisting ? existingChecks(repo, ref, gh) : [];
  const required = [...new Set([...existing, ...checks])];
  changeSettings(["--method", "PUT", `repos/${repo}/branches/${ref}/protection`, "--input", "-"], gh, protection(required));
  changeSettings(["--method", "PATCH", `repos/${repo}`, "-F", "allow_auto_merge=true"], gh);
  return `Branch protection is set on ${branch} of ${repo}. Auto-merge is on. Required checks: ${required.join(", ")}`;
}

function repositoryName(option: string | undefined, gh: Gh): string {
  const repo = option ?? currentRepository(gh);
  if (!/^[\w.-]+\/[\w.-]+$/.test(repo)) throw new Error(`--repo must be owner/name, not ${JSON.stringify(repo)}.`);
  return repo;
}

function currentRepository(gh: Gh): string {
  try {
    return gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim();
  } catch (error) {
    throw new Error(`Cannot find the repository of the current directory. Set --repo owner/name. ${reply(error)}`);
  }
}

// The CI workflow of this repository has no gate job. A required check that never reports blocks each merge.
function defaultChecks(repo: string): string {
  return repo === "tomiwu/actions" ? "actionlint,zizmor,shellcheck,test,crap" : "gate";
}

function splitChecks(list: string): string[] {
  const checks = list.split(",").map((check) => check.trim()).filter(Boolean);
  if (checks.length === 0) throw new Error("--checks must have a minimum of one check.");
  return [...new Set(checks)];
}

function dryRun(checks: string[], keepExisting: boolean): string {
  if (keepExisting) console.error("The dry run does not read the existing checks. They are not in this JSON.");
  return protection(checks);
}

function protection(contexts: string[]): string {
  return JSON.stringify({
    required_status_checks: { strict: true, contexts },
    enforce_admins: true,
    required_pull_request_reviews: { required_approving_review_count: 0 },
    restrictions: null,
    allow_force_pushes: false,
    allow_deletions: false,
  }, null, 2);
}

function readWorkflow(repo: string, ref: string, file: string, gh: Gh): string {
  try {
    return gh(["api", `repos/${repo}/contents/${file}?ref=${ref}`, "-H", "Accept: application/vnd.github.raw"]);
  } catch (error) {
    throw new Error(`Cannot read ${file} in ${repo}. Set --workflow to the file with the required jobs. ${reply(error)}`);
  }
}

export function checkJobs(workflow: string, checks: string[]) {
  const jobs = parse(workflow).jobs ?? {};
  const names = new Set(Object.keys(jobs).map((id) => jobs[id]?.name ?? id));
  for (const check of checks) {
    if (!names.has(check)) throw new Error(`CI job ${check} is missing. Branch protection is not changed.`);
  }
}

// The branch data has the checks also when the branch has no protection. The protection data gives HTTP 404.
function existingChecks(repo: string, ref: string, gh: Gh): string[] {
  const { protection } = JSON.parse(gh(["api", `repos/${repo}/branches/${ref}`]));
  return protection?.required_status_checks?.contexts ?? [];
}

function changeSettings(args: string[], gh: Gh, input?: string) {
  try {
    gh(["api", ...args], input);
  } catch (error) {
    const message = reply(error);
    if (!message.includes("HTTP 403")) throw error;
    throw new Error(`The token has no admin permission. ${MISSING_SCOPE} ${message}`);
  }
}

/** Gives the error text of `gh`. The text of a failed start of `gh` is in the message. */
function reply(error: unknown): string {
  const { stderr, message } = error as Error & { stderr?: string };
  return (stderr || message).trim();
}

if (import.meta.main) {
  try {
    console.log(protectMain(process.argv.slice(2), (args, input) =>
      execFileSync("gh", args, { encoding: "utf8", input, stdio: "pipe" })));
  } catch (error) {
    console.error(`protect-main: ${reply(error)}`);
    process.exitCode = 1;
  }
}
