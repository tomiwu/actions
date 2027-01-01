import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DEPENDABOT = "dependabot[bot]";
const METHODS = ["squash", "merge", "rebase"];

interface PullRequest {
  number: number;
  user: { login: string };
  head: { ref: string; sha: string; repo: { full_name: string } | null };
  base: { ref: string };
  auto_merge: { enabled_by: { login: string } } | null;
}

interface Event {
  repository: { full_name: string };
  pull_request?: PullRequest;
}

type PullRequestEvent = Required<Event>;

interface Options {
  majorLabel: string;
  extraBranchPrefixes: string;
  mergeMethod: string;
  updateType: string;
}

interface Decision {
  action: "merge" | "label" | "reject";
  reason: string;
}

type Gh = (...args: string[]) => string;

export function decide({ repository, pull_request: pr }: PullRequestEvent, options: Options): Decision {
  const branch = pr.head.ref;
  if (pr.head.repo?.full_name !== repository.full_name) {
    return { action: "reject", reason: `the branch ${branch} is not in ${repository.full_name}` };
  }
  const fromDependabot = pr.user.login === DEPENDABOT;
  if (!acceptedBranch(branch, fromDependabot, options.extraBranchPrefixes)) {
    return { action: "reject", reason: `the branch ${branch} is not a dependency update` };
  }
  if (fromDependabot) return decideUpdate(options.updateType);
  return { action: "merge", reason: `the branch ${branch} has an accepted prefix` };
}

function acceptedBranch(branch: string, fromDependabot: boolean, extraPrefixes: string): boolean {
  if (fromDependabot && /^dependabot[/_-]/.test(branch)) return true;
  const prefixes = extraPrefixes.match(/\S+/g) ?? [];
  return prefixes.some((prefix) => branch.startsWith(prefix));
}

function decideUpdate(updateType: string): Decision {
  if (updateType === "version-update:semver-major") return { action: "label", reason: "major update" };
  if (updateType === "version-update:semver-minor") return { action: "merge", reason: "minor update" };
  if (updateType === "version-update:semver-patch") return { action: "merge", reason: "patch update" };
  return { action: "reject", reason: "the update type is unknown" };
}

export function autoMerge({ repository, pull_request }: Event, options: Options, gh: Gh): string {
  if (!METHODS.includes(options.mergeMethod)) {
    throw new Error(`merge-method is ${options.mergeMethod}. It must be one of: ${METHODS.join(", ")}.`);
  }
  if (!pull_request) throw new Error("The workflow needs a pull_request event.");
  const event = { repository, pull_request };
  const { action, reason } = decide(event, options);
  if (action === "merge") enableMerge(event, options.mergeMethod, gh);
  if (action === "label") addLabel(event, options.majorLabel, gh);
  return `${action}: ${reason}`;
}

function enableMerge({ repository, pull_request: pr }: PullRequestEvent, method: string, gh: Gh) {
  const repo = repository.full_name;
  // Without required checks, `gh pr merge --auto` merges immediately.
  if (!hasRequiredChecks(repo, pr.base.ref, gh)) {
    throw new Error(`The branch ${pr.base.ref} has no required checks. Auto-merge is not enabled.`);
  }
  gh("pr", "merge", `${pr.number}`, "--repo", repo, "--auto", `--${method}`, "--match-head-commit", pr.head.sha);
}

interface Rule {
  type: string;
  parameters?: { required_status_checks?: { context: string }[] };
}

function hasRequiredChecks(repo: string, branch: string, gh: Gh): boolean {
  const ref = encodeURIComponent(branch);
  const { protection } = JSON.parse(gh("api", `repos/${repo}/branches/${ref}`));
  const checks = protection?.required_status_checks;
  if (protection?.enabled && checks?.enforcement_level !== "off" && checks?.contexts?.length) return true;
  const pages: Rule[][] = JSON.parse(gh("api", `repos/${repo}/rules/branches/${ref}`, "--paginate", "--slurp"));
  return pages.flat().some((rule) => rule.type === "required_status_checks" && rule.parameters?.required_status_checks?.length);
}

function addLabel({ repository, pull_request: pr }: PullRequestEvent, label: string, gh: Gh) {
  const repo = repository.full_name;
  // A minor update can become a major update. Do not change the decision of a person.
  if (pr.auto_merge?.enabled_by.login === "github-actions[bot]") {
    gh("pr", "merge", `${pr.number}`, "--repo", repo, "--disable-auto");
  }
  gh("api", "--method", "POST", `repos/${repo}/issues/${pr.number}/labels`, "-f", `labels[]=${label}`);
}

if (import.meta.main) {
  const env = process.env;
  try {
    const result = autoMerge(JSON.parse(readFileSync(env.GITHUB_EVENT_PATH!, "utf8")), {
      majorLabel: env.MAJOR_LABEL!,
      extraBranchPrefixes: env.EXTRA_BRANCH_PREFIXES!,
      mergeMethod: env.MERGE_METHOD!,
      updateType: env.UPDATE_TYPE!,
    }, (...args) => execFileSync("gh", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
    console.log(`::notice::${result}`);
  } catch (error) {
    console.log(`::error::${(error as Error).message}`);
    process.exitCode = 1;
  }
}
