import { spawnSync } from "node:child_process";
import { appendFileSync } from "node:fs";
import { delimiter, dirname, join } from "node:path";
import { ensureTool } from "./tools.ts";

type Env = NodeJS.ProcessEnv;

interface Manager {
  install: string;
  /** Makes the tools of the install command available and gives their directory. */
  prepare: (cwd: string, env: Env) => string;
  /** Saves the variables for the next steps and gives the directories of the environment that are not the directory of the tools. */
  finish: (cwd: string, env: Env) => string[];
}

const MANAGERS: Record<string, Manager> = {
  uv: {
    install: "uv sync --locked",
    prepare: () => dirname(ensureTool("uv")),
    finish: (cwd, env) => {
      // In a uv workspace, the environment is not in the project directory.
      const prefix = run("uv", ["run", "--no-sync", "python", "-c", "import sys; print(sys.prefix)"], cwd, env).trim();
      if (env.UV_PYTHON) save("GITHUB_ENV", `UV_PYTHON=${env.UV_PYTHON}`);
      return [`${prefix}/bin`];
    },
  },
  pip: {
    install: "pip install -r requirements.txt",
    prepare: (cwd, env) => {
      run("python3", ["-m", "venv", ".venv"], cwd, env, "inherit");
      return join(cwd, ".venv/bin");
    },
    finish: () => [],
  },
};

class ExitError extends Error {
  readonly code: number;

  constructor(command: string, code: number) {
    super(`${command} failed with the exit code ${code}`);
    this.code = code;
  }
}

/** Installs the packages of the project. The next steps get the commands of its virtual environment on PATH. */
export function installPython(cwd = process.cwd()) {
  const manager = selectManager(process.env.PACKAGE_MANAGER || "uv");
  const env = withoutEmptyUvPython();
  const tools = manager.prepare(cwd, env);
  env.PATH = `${tools}${delimiter}${env.PATH}`;
  run("bash", ["-eo", "pipefail", "-c", process.env.INSTALL_COMMAND || manager.install], cwd, env, "inherit");
  for (const path of [tools, ...manager.finish(cwd, env)]) save("GITHUB_PATH", path);
}

function selectManager(name: string): Manager {
  if (!Object.hasOwn(MANAGERS, name)) throw new Error(`unknown package manager: ${name}`);
  return MANAGERS[name]!;
}

/** An empty UV_PYTHON is not valid for uv. */
function withoutEmptyUvPython(): Env {
  const { UV_PYTHON, ...env } = process.env;
  return UV_PYTHON ? { ...env, UV_PYTHON } : env;
}

function run(command: string, args: string[], cwd: string, env: Env, stdout: "pipe" | "inherit" = "pipe"): string {
  const result = spawnSync(command, args, { cwd, env, encoding: "utf8", stdio: ["inherit", stdout, "inherit"] });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new ExitError(command, result.status ?? 1);
  return result.stdout ?? "";
}

function save(variable: string, line: string) {
  const file = process.env[variable];
  if (file) appendFileSync(file, `${line}\n`);
}

/** Gives the exit code: the code of a failed command, or 2 when the setup cannot run. */
export function main(cwd?: string): number {
  try {
    installPython(cwd);
    return 0;
  } catch (error) {
    console.error(`install-python: ${(error as Error).message}`);
    return error instanceof ExitError ? error.code : 2;
  }
}

if (import.meta.main) process.exitCode = main();
