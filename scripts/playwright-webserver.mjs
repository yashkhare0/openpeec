#!/usr/bin/env node

import path from "node:path";
import process from "node:process";
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const repoRoot = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  ".."
);
const target = process.argv[2];
const e2eConvexUrl =
  process.env.E2E_CONVEX_URL?.trim() || "http://127.0.0.1:3210";
const frontendPort = process.env.E2E_FRONTEND_PORT?.trim() || "5999";

const commands = {
  backend: {
    command: process.execPath,
    args: [path.join(repoRoot, "scripts", "dev-backend.mjs")],
  },
  frontend: {
    command: process.execPath,
    args: [
      path.join(
        path.dirname(require.resolve("vite/package.json")),
        "bin",
        "vite.js"
      ),
      "--host",
      "127.0.0.1",
      "--port",
      frontendPort,
      "--strictPort",
    ],
  },
};

const selected = commands[target];
if (!selected) {
  console.error(
    "Usage: node scripts/playwright-webserver.mjs <backend|frontend>"
  );
  process.exit(1);
}

const child = spawn(selected.command, selected.args, {
  cwd: repoRoot,
  env: { ...process.env, VITE_CONVEX_URL: e2eConvexUrl },
  stdio: "inherit",
});

child.on("exit", (code, signal) => {
  if (signal) {
    process.kill(process.pid, signal);
    return;
  }
  process.exit(code ?? 0);
});

process.once("SIGINT", () => {
  child.kill("SIGINT");
});
process.once("SIGTERM", () => {
  child.kill("SIGTERM");
});
