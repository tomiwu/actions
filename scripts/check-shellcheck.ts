import { gitFiles, runLint } from "../src/lint.ts";
import { ensureTool } from "../src/tools.ts";

process.chdir(process.argv[2] ?? ".");
const files = gitFiles("*.sh");
if (files.length === 0) {
  console.log("shellcheck: no *.sh files");
} else {
  const severity = process.env.SHELLCHECK_SEVERITY || "style";
  process.exitCode = runLint(ensureTool("shellcheck"), [
    "--external-sources", `--severity=${severity}`, "--", ...files,
  ]);
  if (process.exitCode === 0) console.log(`shellcheck: ${files.length} file(s)`);
}
