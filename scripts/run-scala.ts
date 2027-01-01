import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";

const data = "target/crap";
const mill = ["./mill", "--ticker", "false"] as const;

function scalaVersion() {
  return process.env.SCALA_VERSION ? ["--scala-version", process.env.SCALA_VERSION] : [];
}

function coverageOptions() {
  return [`-coverage-out:${process.cwd()}/${data}/coverage`, `-sourceroot:${process.cwd()}`];
}

async function run([command, ...args]: [string, ...string[]], output: "inherit" | "capture" | "tee" = "inherit") {
  const child = spawn(command, args, { stdio: ["inherit", output === "inherit" ? "inherit" : "pipe", "inherit"] });
  let text = "";
  child.stdout?.setEncoding("utf8").on("data", (chunk) => { text += chunk; });
  if (output === "tee") child.stdout!.pipe(process.stdout, { end: false });
  const [code] = await once(child, "close");
  if (code !== 0) throw new Error(`${command} failed`, { cause: code ?? 1 });
  return text;
}

function writeClasspath(text: string) {
  if (!text.trim()) throw new Error("the build tool did not supply a classpath");
  mkdirSync(data, { recursive: true });
  writeFileSync(join(data, "classpath.txt"), `${text.trimEnd()}\n`);
}

async function scalaCoverage() {
  const options = [...scalaVersion(), ...coverageOptions().flatMap((flag) => ["-O", flag])];
  await run(["scala-cli", "clean", "."]);
  await run(["scala-cli", "compile", ".", ...options, "-d", join(process.cwd(), data, "classes")]);
  writeClasspath(await run(["scala-cli", "compile", ".", ...options, "--print-class-path"], "capture"));
  await run(["scala-cli", "test", ".", ...options]);
}

async function sbtCoverage() {
  const flags = coverageOptions().map((flag) => JSON.stringify(flag)).join(", ");
  const command = `; set ThisBuild / scalacOptions ++= Seq(${flags}); clean; test; export Test/fullClasspath`;
  const log = await run(["sbt", "-batch", command], "tee");
  writeClasspath(log.split(/\r?\n/).filter((line) => line.startsWith("/")).join("\n"));
}

function millClasspath(json: string) {
  const cache = process.platform === "darwin" ? "Library/Caches/Coursier/v1" : ".cache/coursier/v1";
  const paths = new Map([
    ["$COURSIER", process.env.COURSIER_CACHE || join(homedir(), cache)],
    ["$WORKSPACE", process.cwd()],
    ["$MILL_OUT", join(process.cwd(), "out")],
  ]);
  const entries = Object.values<string | string[]>(JSON.parse(json)).flat();
  return entries
    .map((entry) => entry.replace(/^q?ref:v\d+:(?:[0-9a-f]*:)+/, ""))
    .map((path) => path.replace(/^\$\w+(?=\/)/, (key) => paths.get(key) ?? key))
    .filter((path) => path.startsWith("/")).join("\n");
}

async function millCoverage() {
  await run([...mill, "clean"]);
  await run([...mill, "__.test"]);
  const json = await run([...mill, "show", "__.runClasspath"], "capture");
  writeClasspath(millClasspath(json));
}

const tasks = new Map<string, () => Promise<unknown>>([
  ["scala-cli format", () => run(["scala-cli", "fmt", "--check", "."])],
  ["scala-cli lint", () => run(["scala-cli", "--power", "fix", "--check", ".", ...scalaVersion()])],
  ["scala-cli test", () => run(["scala-cli", "test", ".", ...scalaVersion()])],
  ["scala-cli coverage", scalaCoverage],
  ["sbt format", () => run(["sbt", "-batch", "; scalafmtCheckAll; scalafmtSbtCheck"])],
  ["sbt lint", () => run(["sbt", "-batch", "scalafixAll --check"])],
  ["sbt test", () => run(["sbt", "-batch", "test"])],
  ["sbt coverage", sbtCoverage],
  ["mill format", () => run([...mill, "mill.scalalib.scalafmt/checkFormatAll"])],
  ["mill lint", () => run([...mill, "__.fix", "--check"])],
  ["mill test", () => run([...mill, "__.test"])],
  ["mill coverage", millCoverage],
]);

export async function runScalaTask(tool: string, task: string) {
  const execute = tasks.get(`${tool} ${task}`);
  if (!execute) throw new Error(`unknown task or build tool: ${task}, ${tool}`);
  // An incremental build does not write coverage data for files that did not change.
  if (task === "coverage") rmSync(data, { recursive: true, force: true });
  await execute();
}

if (import.meta.main) {
  try {
    await runScalaTask(process.env.BUILD_TOOL || "scala-cli", process.argv[2]!);
  } catch (error) {
    const { message, cause } = error as Error;
    console.error(`run-scala: ${message}`);
    process.exitCode = typeof cause === "number" ? cause : 2;
  }
}
