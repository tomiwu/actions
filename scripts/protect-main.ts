import { execFileSync, spawnSync } from "node:child_process";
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
  'Missing scope: "Administration" (read and write) and "Contents" (read) for a fine-grained token, or "repo" for a classic token.';

type Gh = (args: string[], input?: string) => string;
type StatusChecks = { contexts?: string[]; checks?: { context: string; app_id?: number | null }[] };

export function protectMain(args: string[], run: Gh): string {
  const gh = github(run);
  const { repo, branch, workflow, checks, keepExisting, dryRun } = options(args, gh);
  if (dryRun) return preview(checks, keepExisting);

  const ref = encodeURIComponent(branch);
  if (workflow) checkJobs(readWorkflow(repo, ref, workflow, gh), checks);
  const path = `repos/${repo}/branches/${ref}`;
  const existing = keepExisting ? existingChecks(path, gh) : {};
  const { names, body } = mergeChecks(checks, existing);
  gh(["api", "--method", "PUT", `${path}/protection`, "--input", "-"], body);
  gh(["api", "--method", "PATCH", `repos/${repo}`, "-F", "allow_auto_merge=true"]);
  return `Branch protection is set on ${branch} of ${repo}. Auto-merge is on. Required checks: ${names.join(", ")}`;
}

function options(args: string[], gh: Gh) {
  const { values } = parseArgs({ args, options: OPTIONS });
  const { branch, workflow, "keep-existing": keepExisting, "dry-run": dryRun } = values;
  if (spawnSync("git", ["check-ref-format", `refs/heads/${branch}`]).status !== 0) {
    throw new Error("--branch must be a valid branch name.");
  }
  const repo = values.repo ?? currentRepository(gh, dryRun);
  if (!/^[\w-]+\/(?!\.{1,2}$)[\w.-]+$/.test(repo)) throw new Error("--repo must be owner/name.");
  const checks = splitChecks(values.checks ?? defaultChecks(repo));
  return { repo, branch, workflow, checks, keepExisting, dryRun };
}

function currentRepository(gh: Gh, dryRun: boolean): string {
  try {
    if (dryRun) {
      const url = execFileSync("git", ["remote", "get-url", "origin"], { encoding: "utf8", stdio: "pipe" });
      return url.trim().match(/[/:]([\w-]+\/[\w.-]+?)(?:\.git)?\/?$/)?.[1] ?? "";
    }
    return gh(["repo", "view", "--json", "nameWithOwner", "--jq", ".nameWithOwner"]).trim();
  } catch (error) {
    throw new Error(`Cannot find the repository of the current directory. Set --repo owner/name. ${reply(error)}`);
  }
}

// This repository has no gate job.
function defaultChecks(repo: string): string {
  return repo.toLowerCase() === "tomiwu/actions" ? "actionlint,zizmor,shellcheck,test,crap" : "gate";
}

function splitChecks(list: string): string[] {
  const checks = list.split(",").map((check) => check.trim()).filter(Boolean);
  if (checks.length === 0) throw new Error("--checks must have a minimum of one check.");
  return [...new Set(checks)];
}

function preview(checks: string[], keepExisting: boolean): string {
  if (keepExisting) console.error("The dry run does not read the existing checks. They are not in this JSON.");
  return protection({ contexts: checks });
}

function mergeChecks(requested: string[], { contexts = [], checks = [] }: StatusChecks) {
  const kept = new Set(checks.map((check) => check.context));
  const names = [...new Set([...contexts, ...kept, ...requested])];
  if (!checks.length) return { names, body: protection({ contexts: names }) };
  // GitHub uses null for any app in a reply and -1 in a request.
  const existing = checks.map(({ context, app_id }) => ({ context, app_id: app_id === null ? -1 : app_id }));
  const added = names.filter((name) => !kept.has(name)).map((context) => ({ context }));
  return { names, body: protection({ checks: [...existing, ...added] }) };
}

function protection(required: StatusChecks): string {
  return JSON.stringify({
    required_status_checks: { strict: true, ...required },
    enforce_admins: true,
    required_pull_request_reviews: { required_approving_review_count: 0 },
    restrictions: null,
    allow_force_pushes: false,
    allow_deletions: false,
  }, null, 2);
}

function readWorkflow(repo: string, ref: string, file: string, gh: Gh): string {
  const path = file.split("/").map(encodeURIComponent).join("/");
  try {
    return gh(["api", `repos/${repo}/contents/${path}?ref=${ref}`, "-H", "Accept: application/vnd.github.raw"]);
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

// The protection endpoint returns HTTP 404 for an unprotected branch.
function existingChecks(path: string, gh: Gh): StatusChecks {
  const { protection } = JSON.parse(gh(["api", path]));
  return protection?.required_status_checks ?? {};
}

function github(run: Gh): Gh {
  return (args, input) => {
    try {
      return run(args, input);
    } catch (error) {
      const message = reply(error);
      throw new Error(message.includes("HTTP 403") ? `${MISSING_SCOPE} ${message}` : message);
    }
  };
}

function reply(error: unknown): string {
  const { stderr, message } = error as Error & { stderr?: string };
  return redact((stderr || message).trim());
}

function redact(text: string): string {
  for (const key of ["GH_TOKEN", "GITHUB_TOKEN", "GH_ENTERPRISE_TOKEN", "GITHUB_ENTERPRISE_TOKEN"]) {
    const token = process.env[key];
    if (token) text = text.replaceAll(token, "[REDACTED]");
  }
  return text.replace(/(?:github_pat_|gh[pousr]_)\w{20,}/g, "[REDACTED]");
}

if (import.meta.main) {
  try {
    const result = protectMain(process.argv.slice(2), (args, input) =>
      execFileSync("gh", args, { encoding: "utf8", input, stdio: "pipe" }));
    console.log(redact(result));
  } catch (error) {
    console.error(`protect-main: ${reply(error)}`);
    process.exitCode = 1;
  }
}
