#!/usr/bin/env node
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(import.meta.dirname, "../../..");
const directory = join(homedir(), ".openpeec", "aeo");
const usage = [
  "list",
  "show LABEL [RUN_ID]",
  "save LABEL report ENTITY [--providers SLUG,...] [--prompt ID]...",
  "save LABEL results KEY",
];

function readCli(args) {
  const child = spawnSync(process.execPath, ["scripts/openpeec.mjs", ...args], {
    cwd: root,
    encoding: "utf8",
    maxBuffer: 16 * 1024 * 1024,
  });
  if (child.error) throw child.error;
  if (!child.stdout)
    throw new Error(
      "Cannot run OpenPeec CLI. Check the checkout and dependencies."
    );
  const result = JSON.parse(child.stdout);
  if (!result.data || ![0, 3, 4].includes(child.status)) {
    throw new Error(
      result.error?.message ?? "Unexpected OpenPeec CLI response."
    );
  }
  if (result.version !== 1 || result.command !== args[0])
    throw new Error("Unexpected OpenPeec CLI response.");
  return result.data;
}

function listSnapshots(dir) {
  const files = existsSync(dir) ? readdirSync(dir) : [];
  return {
    root,
    snapshots: files
      .filter((f) => f.endsWith(".json"))
      .map((f) => f.slice(0, -5))
      .sort(),
  };
}

function showSnapshot(path, id) {
  const { answers, ...snapshot } = JSON.parse(readFileSync(path, "utf8"));
  if (snapshot.version !== 1 || !Array.isArray(answers))
    throw new Error("Invalid snapshot.");
  if (id === undefined) return snapshot;
  const answer = answers.find((a) => a.id === id);
  if (!answer)
    throw new Error("No saved answer for that run in this snapshot.");
  return { savedAt: snapshot.savedAt, ...answer };
}

function saveSnapshot(path, selection, read) {
  if (!["report", "results"].includes(selection[0]) || selection.length < 2) {
    throw new Error("See aeo.mjs help for supported commands.");
  }
  if (existsSync(path))
    throw new Error("Snapshot already exists. Choose a new label.");
  if (process.env.VITE_CONVEX_URL && read === readCli) {
    throw new Error(
      "Unset inherited VITE_CONVEX_URL so the skill uses the OpenPeec checkout."
    );
  }
  const data = read(selection);
  // Fail before writing if a detail query fails. Preserve blocked and pending pairs in rows.
  const answers = data.rows
    .filter((row) => row.hasAnswer)
    .map((row) => {
      const answer = read(["answer", row.id]);
      if (
        answer.id !== row.id ||
        !answer.answer ||
        (answer.analysis ?? "missing") !== row.analysis ||
        answer.citations.length !== row.citationCount
      ) {
        throw new Error(
          "A run changed during export. Check the report and retry."
        );
      }
      return answer;
    });
  const snapshot = { version: 1, savedAt: new Date().toISOString(), ...data };
  mkdirSync(dirname(path), { recursive: true, mode: 0o700 });
  writeFileSync(path, JSON.stringify({ ...snapshot, answers }), {
    flag: "wx",
    mode: 0o600,
  });
  return snapshot;
}

export function audit(args, dir = directory, read = readCli) {
  const [command = "list", label, ...rest] = args;
  if (command === "help") return { usage };
  if (command === "list" && label === undefined) return listSnapshots(dir);
  if (!label || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(label)) {
    throw new Error(
      "Use a short snapshot label with letters, digits, hyphens or underscores."
    );
  }
  const path = join(dir, label + ".json");
  if (command === "show" && rest.length < 2) return showSnapshot(path, rest[0]);
  if (command === "save") return saveSnapshot(path, rest, read);
  throw new Error("See aeo.mjs help for supported commands.");
}

if (
  process.argv[1] &&
  realpathSync(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  try {
    console.log(JSON.stringify(audit(process.argv.slice(2))));
  } catch (error) {
    console.log(JSON.stringify({ error: error.message }));
    process.exitCode = 1;
  }
}
