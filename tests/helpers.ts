import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { onTestFinished } from "vitest";

export const repoRoot = resolve(import.meta.dirname, "..");

/** Writes the last argument (the address) to URL_FILE and copies ARCHIVE to the file of the option -o. */
export const FAKE_CURL = '#!/bin/sh\nfor url; do :; done\necho "$url" > "$URL_FILE"\nwhile [ "$1" != "-o" ]; do shift; done\ncp "$ARCHIVE" "$2"\n';

/** Makes a temporary git repository with the given files. Removes it after the test. */
export function makeRepo(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), "actions-test-"));
  onTestFinished(() => rmSync(root, { recursive: true, force: true }));
  spawnSync("git", ["init", "-q", root]);
  for (const [name, text] of Object.entries(files)) {
    const path = join(root, name);
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text, { mode: 0o755 });
  }
  return root;
}

/** Returns the contents of the Markdown code blocks with the given language. A block in a list has an indent. */
export function codeBlocks(text: string, language: string): string[] {
  return Array.from(text.matchAll(/^( *)```(\w+)\n([\s\S]*?)^\1```$/gm))
    .flatMap(([, indent, tag, code]) => tag === language ? [code!.replaceAll(new RegExp(`^${indent}`, "gm"), "")] : []);
}

/** Returns the first Markdown code block with the given language that contains the text. */
export function codeBlock(text: string, language: string, contains: string): string {
  return codeBlocks(text, language).find((code) => code.includes(contains))!;
}

/** Returns the GitHub anchor of each Markdown heading. */
export function anchors(text: string): string[] {
  return Array.from(text.matchAll(/^#+ (.+)$/gm), ([, title]) =>
    title!.toLowerCase().replace(/[^\w\- ]/g, "").replaceAll(" ", "-"));
}

/** Runs a script of this repository outside Actions, in the same way as the local gate. */
export function runScript(name: string, args: string[] = [], env: Record<string, string> = {}, cwd = repoRoot) {
  return run("bash", [resolve(repoRoot, "scripts", name), ...args], env, cwd);
}

export function run(command: string, args: string[], env: Record<string, string> = {}, cwd = repoRoot) {
  // A nested vitest process must not read the worker variables of this process.
  const inherited = Object.entries(process.env).filter(([key]) => !/^(VITEST|NODE_ENV|CRAP_|COVERAGE_|npm_)/.test(key));
  const result = spawnSync(command, args, {
    cwd,
    encoding: "utf8",
    env: { ...Object.fromEntries(inherited), ...env },
  });
  return { status: result.status, output: `${result.stdout}${result.stderr}` };
}
