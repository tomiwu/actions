import { execFileSync } from "node:child_process";

const BOT = "github-actions[bot]";
const ALERT_FOOTER = `The stale-work check updates this issue. It closes this issue when no stale work remains.
It does not restart, merge, close or label other issues or pull requests.`;
const GREEN = ["success", "neutral", "skipped"];
// GitHub permits 65536 characters in an issue and 256 in a title.
const MAX_LINES = 100;

interface Item {
  number: number;
  title: string;
  updated_at: string;
}

interface Issue extends Item {
  user: { login: string } | null;
  body: string | null;
  labels: { name: string }[];
  pull_request?: object;
}

interface PullRequest extends Item {
  head: { sha: string };
}

interface CheckRuns {
  check_runs: { status: string; conclusion: string | null }[];
}

interface Options {
  repository: string;
  staleHours: number;
  alertTitle: string;
  label: string;
  dryRun: boolean;
}

type Gh = (...args: string[]) => string;

class StaleWorkError extends Error {}

export function staleWork(input: Options, gh: Gh, now = Date.now()): string {
  const options = checkOptions(input);
  const issues = readOpen<Issue>(options.repository, "issues", gh)
    .filter((issue) => !issue.pull_request);
  const alert = issues.find((issue) => isAlert(issue, options.alertTitle));
  const items = findStale(issues.filter((issue) => issue !== alert), options, now, gh);
  const summary = summarize(items);
  if (options.dryRun) return `dry run: ${summary} No issue is changed.`;
  return summary + writeAlert(options, alert, items, gh);
}

function isAlert(issue: Issue, title: string): boolean {
  // Other workflows use the same bot.
  return issue.title === title && issue.user?.login === BOT &&
    issue.body?.replaceAll("\r\n", "\n").trimEnd().endsWith(ALERT_FOOTER) === true;
}

function summarize(items: Item[]): string {
  if (!items.length) return "There is no stale work.";
  return `${items.length} stale item(s): ${items.map((item) => `#${item.number}`).join(", ")}.`;
}

function checkOptions(options: Options): Options {
  const alertTitle = options.alertTitle.trim();
  const label = options.label.trim();
  if (!Number.isFinite(options.staleHours) || options.staleHours <= 0) {
    throw new StaleWorkError("Set stale-hours to a finite number greater than 0.");
  }
  if (!alertTitle) throw new StaleWorkError("Set alert-title to a text that is not empty.");
  if (!label) throw new StaleWorkError("Set label to a text that is not empty.");
  return { ...options, alertTitle, label };
}

function readPages<T>(path: string, gh: Gh): T[] {
  return JSON.parse(gh("api", "--paginate", "--slurp", path));
}

function readOpen<T>(repository: string, type: "issues" | "pulls", gh: Gh): T[] {
  return readPages<T[]>(`repos/${repository}/${type}?state=open&per_page=100`, gh).flat();
}

function findStale(issues: Issue[], { repository, staleHours, label }: Options, now: number, gh: Gh): Item[] {
  const limit = now - staleHours * 3_600_000;
  const pulls = readOpen<PullRequest>(repository, "pulls", gh);
  return [
    ...issues.filter((issue) => hasLabel(issue, label) && lastChange(issue) < limit),
    ...pulls.filter((pull) => lastChange(pull) < limit && isGreen(repository, pull.head.sha, gh)),
  ].sort((a, b) => lastChange(a) - lastChange(b));
}

function lastChange(item: Item): number {
  const time = Date.parse(item.updated_at);
  if (Number.isNaN(time)) throw new StaleWorkError("GitHub returned an invalid updated_at value.");
  return time;
}

function hasLabel(issue: Issue, label: string): boolean {
  return issue.labels.some(({ name }) => name.toLowerCase() === label.toLowerCase());
}

function isGreen(repository: string, sha: string, gh: Gh): boolean {
  const pages = readPages<CheckRuns>(`repos/${repository}/commits/${sha}/check-runs?per_page=100`, gh);
  const runs = pages.flatMap((page) => page.check_runs);
  return runs.length > 0 && runs.every((run) => run.status === "completed" && GREEN.includes(run.conclusion ?? ""));
}

function writeAlert(options: Options, alert: Issue | undefined, items: Item[], gh: Gh): string {
  const path = `repos/${options.repository}/issues`;
  if (items.length > 0) {
    const body = `body=${alertBody(options, items)}`;
    const reply = alert
      ? gh("api", "--method", "PATCH", `${path}/${alert.number}`, "-f", body)
      : gh("api", "--method", "POST", path, "-f", `title=${options.alertTitle}`, "-f", body);
    return ` The alert issue #${JSON.parse(reply).number} is open.`;
  }
  if (!alert) return "";
  gh("api", "--method", "PATCH", `${path}/${alert.number}`, "-f", "state=closed", "-f", "state_reason=completed");
  return ` The alert issue #${alert.number} is closed.`;
}

function alertBody({ repository, staleHours, label }: Options, items: Item[]): string {
  // A direct link can change updated_at on the linked issue.
  const lines = items.slice(0, MAX_LINES).map(({ number, title, updated_at }) =>
    `- [#${number}](https://redirect.github.com/${repository}/issues/${number}) ${code(title)}, last change ${updated_at}`);
  if (items.length > MAX_LINES) lines.push(`- ${items.length - MAX_LINES} more`);
  return [
    `These open issues with the label ${code(label)} and green pull requests have no change for more than ${staleHours} hours:`,
    "",
    ...lines,
    "",
    ALERT_FOOTER,
  ].join("\n");
}

function code(text: string): string {
  return `\`${text.replaceAll("`", "'")}\``;
}

if (import.meta.main) {
  const env = process.env;
  try {
    const result = staleWork({
      repository: env.GITHUB_REPOSITORY!,
      staleHours: Number(env.STALE_HOURS),
      alertTitle: env.ALERT_TITLE!,
      label: env.LABEL!,
      dryRun: env.DRY_RUN !== "false",
    }, (...args) => execFileSync("gh", args, {
      encoding: "utf8", maxBuffer: Infinity, stdio: "pipe",
    }));
    console.log(`::notice::${result}`);
  } catch (error) {
    // A child process error can contain the full alert text.
    const message = error instanceof StaleWorkError ? error.message : "The GitHub CLI request failed.";
    console.log(`::error::${message}`);
    process.exitCode = 1;
  }
}
