import {
  mkdirSync,
  writeFileSync,
  readFileSync,
  readdirSync,
  renameSync,
  unlinkSync,
  openSync,
  closeSync,
  existsSync,
} from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { domainOf } from "./profile.mjs";
export const home = join(homedir(), ".openpeec");

export function label(value) {
  if (
    typeof value !== "string" ||
    !/^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/.test(value)
  )
    throw new Error(
      "Use a short identifier with letters, digits, dots, underscores or hyphens."
    );
  return value;
}
function files(path) {
  try {
    return readdirSync(path, { withFileTypes: true });
  } catch (err) {
    if (err.code === "ENOENT") return [];
    throw err;
  }
}
export function catalog(base = home) {
  const products = files(join(base, "growth"))
    .filter(
      (d) =>
        d.isDirectory() &&
        existsSync(join(base, "growth", d.name, "project.json"))
    )
    .map((d) => d.name)
    .sort();
  const snapshots = files(join(base, "aeo"))
    .filter((f) => f.isFile() && f.name.endsWith(".json"))
    .map((f) => f.name.slice(0, -5))
    .sort();
  return { products, snapshots };
}
function read(file) {
  return JSON.parse(readFileSync(file, "utf8"));
}
function atomic(file, data) {
  const temp = file + "." + randomUUID() + ".tmp";
  try {
    writeFileSync(temp, JSON.stringify(data), { mode: 0o600, flag: "wx" });
    renameSync(temp, file);
  } finally {
    if (existsSync(temp)) unlinkSync(temp);
  }
}
export function product(base, domain) {
  const root = join(base, "growth", domainOf(domain));
  const file = join(root, "project.json");
  const lock = join(root, "writing.lock");
  return {
    load: () =>
      existsSync(file)
        ? read(file)
        : { version: 1, history: [], experiments: [] },
    save: (state) => atomic(file, state),
    importSnapshot: (id) => read(join(base, "aeo", label(id) + ".json")),
    snapshot: (id) => read(join(root, "run-" + label(id) + ".json")),
    writeSnapshot: (id, data) =>
      atomic(join(root, "run-" + label(id) + ".json"), data),
    async write(fn) {
      mkdirSync(root, { recursive: true, mode: 0o700 });
      let fd;
      try {
        fd = openSync(lock, "wx", 0o600);
      } catch (e) {
        if (e.code === "EEXIST")
          throw new Error(
            "An update is in progress. If it was interrupted, check the project writing.lock before retrying."
          );
        throw e;
      }
      function release() {
        process.removeListener("exit", release);
        closeSync(fd);
        unlinkSync(lock);
      }
      process.once("exit", release);
      try {
        writeFileSync(fd, String(process.pid));
        return await fn();
      } finally {
        release();
      }
    },
  };
}
