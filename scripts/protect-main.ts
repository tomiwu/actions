import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { parse } from "yaml";

export function requiredChecks(workflow: string, requested: string): string[] {
  const checks = requested.match(/\S+/g);
  if (!checks) throw new Error("PROTECT_CHECKS must specify at least one check");
  const jobs = parse(workflow).jobs;
  const names = new Set(Object.keys(jobs).map((id) => jobs[id]?.name ?? id));
  for (const check of checks) {
    if (!names.has(check)) throw new Error(`CI job ${check} is missing. Branch protection is not changed.`);
  }
  return checks;
}

function protect(repo: string, branch: string, file: string, requested: string) {
  const ref = encodeURIComponent(branch);
  const workflow = execFileSync("gh", [
    "api", `repos/${repo}/contents/${file}?ref=${ref}`, "-H", "Accept: application/vnd.github.raw",
  ], { encoding: "utf8" });
  const checks = requiredChecks(workflow, requested);
  const body = parse(readFileSync(0, "utf8"));
  body.required_status_checks.contexts = checks;
  execFileSync("gh", ["api", "--method", "PUT", `repos/${repo}/branches/${ref}/protection`, "--input", "-"], {
    input: JSON.stringify(body), stdio: ["pipe", "ignore", "inherit"],
  });
  console.log(`Branch protection is set on ${branch} of ${repo}. Required checks: ${checks.join(" ")}`);
}

if (import.meta.main) {
  protect(
    process.env.PROTECT_REPO || "tomiwu/actions",
    process.env.PROTECT_BRANCH || "main",
    process.env.PROTECT_WORKFLOW || ".github/workflows/ci.yml",
    process.env.PROTECT_CHECKS ?? "",
  );
}
