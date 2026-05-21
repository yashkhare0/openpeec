#!/usr/bin/env node

import process from "node:process";
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";

const DEFAULT_COMMANDS = ["format:check", "typecheck", "lint", "test:once"];
const REVIEWABLE_EXTENSIONS = new Set([
  ".cjs",
  ".css",
  ".html",
  ".js",
  ".json",
  ".mjs",
  ".ts",
  ".tsx",
  ".yaml",
  ".yml",
]);
const REVIEWABLE_FILES = new Set([
  ".dockerignore",
  ".eslintrc.cjs",
  ".gitignore",
  ".prettierrc.json",
  "Dockerfile.dev",
  "compose.yaml",
  "package.json",
  "pnpm-lock.yaml",
  "pnpm-workspace.yaml",
]);

function readStdin() {
  return new Promise((resolve) => {
    let data = "";
    process.stdin.setEncoding("utf8");
    process.stdin.on("data", (chunk) => {
      data += chunk;
    });
    process.stdin.on("end", () => {
      resolve(data);
    });
  });
}

function run(command, args, cwd, timeoutMs = 120_000) {
  const invocation = resolveInvocation(command, args);
  return spawnSync(invocation.command, invocation.args, {
    cwd,
    encoding: "utf8",
    timeout: timeoutMs,
  });
}

function resolveInvocation(command, args) {
  if (process.platform !== "win32") {
    return { command, args };
  }

  if (command === "pnpm") {
    const corepackPnpm = path.join(
      path.dirname(process.execPath),
      "node_modules",
      "corepack",
      "dist",
      "pnpm.js"
    );

    if (fs.existsSync(corepackPnpm)) {
      return { command: process.execPath, args: [corepackPnpm, ...args] };
    }
  }

  if (command === "git") return { command: "git.exe", args };
  return { command, args };
}

function cleanOutput(text) {
  return text.replace(/\u001b\[[0-9;]*m/g, "").trim();
}

function commandOutput(result) {
  return cleanOutput([result.stdout, result.stderr].filter(Boolean).join("\n"));
}

function emitWarning(message) {
  process.stdout.write(
    JSON.stringify({
      continue: true,
      systemMessage: message.slice(0, 5000),
    })
  );
}

function relativeChangedFiles(repoRoot) {
  const commands = [
    ["diff", "--name-only", "--diff-filter=ACMRTUXB"],
    ["diff", "--cached", "--name-only", "--diff-filter=ACMRTUXB"],
    ["ls-files", "--others", "--exclude-standard"],
  ];

  const files = new Set();
  for (const args of commands) {
    const result = run("git", args, repoRoot);
    if (result.status !== 0) continue;
    for (const line of result.stdout.split(/\r?\n/)) {
      const file = line.trim();
      if (file) files.add(file.replace(/\\/g, "/"));
    }
  }
  return [...files].sort();
}

function isReviewable(file) {
  if (
    file.startsWith("dist/") ||
    file.startsWith("node_modules/") ||
    file.startsWith("runner/artifacts/") ||
    file.startsWith("runner/profiles/")
  ) {
    return false;
  }

  if (REVIEWABLE_FILES.has(file)) return true;
  const dotIndex = file.lastIndexOf(".");
  if (dotIndex === -1) return false;
  return REVIEWABLE_EXTENSIONS.has(file.slice(dotIndex));
}

function configuredCommands() {
  const raw = process.env.OPENPEEC_CODEX_REVIEW_COMMANDS?.trim();
  if (!raw) return DEFAULT_COMMANDS;
  return raw
    .split(",")
    .map((command) => command.trim())
    .filter(Boolean);
}

const hookInput = await readStdin();
let cwd = process.cwd();
try {
  const parsed = hookInput ? JSON.parse(hookInput) : {};
  if (typeof parsed.cwd === "string" && parsed.cwd.trim()) {
    cwd = parsed.cwd;
  }
} catch {
  // Ignore malformed hook input and fall back to the process cwd.
}

if (process.env.OPENPEEC_CODEX_REVIEW_HOOK === "0") {
  process.exit(0);
}

const rootResult = run("git", ["rev-parse", "--show-toplevel"], cwd);
if (rootResult.status !== 0) {
  emitWarning("OpenPeec review gate could not locate the git root.");
  process.exit(0);
}

const repoRoot = rootResult.stdout.trim();
const changedFiles = relativeChangedFiles(repoRoot).filter(isReviewable);
if (changedFiles.length === 0) {
  process.exit(0);
}

const failures = [];
for (const script of configuredCommands()) {
  const result = run("pnpm", [script], repoRoot, 180_000);
  if (result.status === 0) continue;

  const status =
    result.error?.code === "ETIMEDOUT"
      ? "timed out"
      : `exited with ${result.status ?? "unknown status"}`;
  const details = commandOutput(result).split(/\r?\n/).slice(-20).join("\n");
  failures.push(`pnpm ${script} ${status}${details ? `\n${details}` : ""}`);
}

if (failures.length > 0) {
  emitWarning(
    [
      "OpenPeec review gate found failing checks after changes to:",
      changedFiles
        .slice(0, 12)
        .map((file) => `- ${file}`)
        .join("\n"),
      changedFiles.length > 12
        ? `- ...and ${changedFiles.length - 12} more`
        : "",
      "",
      failures.join("\n\n"),
      "",
      "Run `pnpm check:local` locally before handing this back.",
    ]
      .filter(Boolean)
      .join("\n")
  );
}
