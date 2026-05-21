#!/usr/bin/env node

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import process from "node:process";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);

function run(command, args, options = {}) {
  const invocation = resolveInvocation(command, args);
  return spawnSync(invocation.command, invocation.args, {
    cwd: repoRoot,
    encoding: "utf8",
    timeout: options.timeoutMs ?? 15_000,
  });
}

function resolveInvocation(command, args) {
  if (process.platform !== "win32") {
    return { command, args };
  }

  if (command === "node") {
    return { command: process.execPath, args };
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

  if (command === "docker") return { command: "docker.exe", args };
  if (command === "git") return { command: "git.exe", args };
  return { command, args };
}

function output(result) {
  return [result.stdout, result.stderr].filter(Boolean).join("\n").trim();
}

function parseVersion(text) {
  const match = text.match(/(\d+)\.(\d+)\.(\d+)/);
  if (!match) return null;
  return match.slice(1).map((part) => Number.parseInt(part, 10));
}

function versionAtLeast(actual, minimum) {
  const current = parseVersion(actual);
  const required = parseVersion(minimum);
  if (!current || !required) return false;

  for (let index = 0; index < required.length; index += 1) {
    if (current[index] > required[index]) return true;
    if (current[index] < required[index]) return false;
  }
  return true;
}

const results = [];

function addResult(level, label, detail) {
  results.push({ level, label, detail });
}

function checkCommand(label, command, args, minimumVersion) {
  const result = run(command, args);
  if (result.status !== 0) {
    addResult("fail", label, output(result) || `${command} is not available.`);
    return null;
  }

  const text = output(result);
  if (minimumVersion && !versionAtLeast(text, minimumVersion)) {
    addResult(
      "fail",
      label,
      `Found ${text}; expected at least ${minimumVersion}.`
    );
    return text;
  }

  addResult("ok", label, text);
  return text;
}

function checkFile(label, filePath, failureDetail) {
  if (fs.existsSync(filePath)) {
    addResult("ok", label, filePath);
    return true;
  }

  addResult("fail", label, failureDetail);
  return false;
}

function checkOptionalFile(label, filePath, detail) {
  addResult(fs.existsSync(filePath) ? "ok" : "warn", label, detail);
}

checkCommand("Node.js", "node", ["--version"], "22.0.0");
checkCommand("pnpm", "pnpm", ["--version"], "11.1.0");
checkCommand("Docker", "docker", ["--version"]);
checkCommand("Docker Compose", "docker", ["compose", "version"]);

const composeConfig = run("docker", ["compose", "config", "--quiet"], {
  timeoutMs: 60_000,
});
if (composeConfig.status === 0) {
  addResult("ok", "Compose config", "compose.yaml is valid.");
} else {
  addResult("fail", "Compose config", output(composeConfig));
}

const codexHome =
  process.env.CODEX_HOME?.trim() || path.join(os.homedir(), ".codex");
checkFile(
  "Codex auth",
  path.join(codexHome, "auth.json"),
  `Codex auth was not found at ${path.join(
    codexHome,
    "auth.json"
  )}. Run codex once on the host before starting the full Compose stack.`
);

checkOptionalFile(
  "Local env",
  path.join(repoRoot, ".env.local"),
  ".env.local is optional; local defaults are used when it is absent."
);

console.log("OpenPeec developer environment");
console.log("");

for (const result of results) {
  const prefix =
    result.level === "ok"
      ? "[ok]"
      : result.level === "warn"
        ? "[warn]"
        : "[fail]";
  console.log(`${prefix} ${result.label}`);
  if (result.detail) {
    console.log(`     ${result.detail.replace(/\n/g, "\n     ")}`);
  }
}

const failures = results.filter((result) => result.level === "fail");
if (failures.length > 0) {
  console.log("");
  console.log(
    "Fix the failing checks, then run `docker compose up --build` for the full local stack."
  );
  process.exitCode = 1;
} else {
  console.log("");
  console.log(
    "Ready. Run `docker compose up --build` for the full local stack."
  );
}
