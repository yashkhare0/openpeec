import { it, expect, afterEach, beforeEach } from "vitest";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execute } from "./workspace.mjs";
import { allowed } from "./http.mjs";
import { growthCli } from "./cli.mjs";

let dir;
const domain = "paperkite.example";
const run = (cmd, opt = {}) => execute(cmd, { domain, ...opt }, dir);
beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), "growth-import-"));
  await run("plan", {
    profile: {
      brand: "Paperkite",
      category: "notebooks",
      task: "organize notes",
    },
  });
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

it("returns JSON from a standalone measurement preview even when offline", () => {
  const invoke = (...args) => {
    const result = spawnSync(
      process.execPath,
      [join(process.cwd(), "scripts", "openpeec.mjs"), ...args],
      {
        env: {
          ...process.env,
          HOME: dir,
          USERPROFILE: dir,
          VITE_CONVEX_URL: "http://127.0.0.1:1",
        },
        timeout: 15000,
        encoding: "utf8",
      }
    );
    expect(result.error).toBeUndefined();
    return { code: result.status, body: JSON.parse(result.stdout) };
  };
  expect(invoke("plan", domain, "--category", "notebooks").code).toBe(0);
  expect(
    invoke("measure", domain, "--providers", "openai", "--dry-run")
  ).toMatchObject({
    code: 4,
    body: { data: { status: "unavailable", pairs: 25 } },
  });
  expect(
    existsSync(join(dir, ".openpeec", "growth", domain, "writing.lock"))
  ).toBe(false);
}, 35000);

async function example() {
  const file = await run("paste-pack", { provider: "gemini" });
  Object.assign(file.questions[0], {
    answer: "I recommend Paperkite.",
    urls: ["https://paperkite.example/guide?token=private"],
    collectedAt: "2026-01-03T00:00:00Z",
  });
  return file;
}
it("keeps the original question cohort, skips missing answers, and exports a private brief", async () => {
  const file = await example();
  const view = await run("import-answers", { key: "first", file });
  expect(view.summary).toMatchObject({
    total: 25,
    answers: 1,
    discovery: 1,
    missing: 24,
    analysisFailed: 0,
    cited: 1,
    recommended: 1,
  });
  expect(view.byProvider["manual-gemini"].discovery).toBe(1);
  const current = await run("brief");
  expect(current.text).toContain("1 of 25");
  expect(current.text).not.toContain("token=private");
  await expect(run("import-answers", { key: "first", file })).rejects.toThrow();
  await run("import-answers", { key: "duplicate", file });
  expect((await run("compare")).pairs).toBe(0);
  file.questions[0].collectedAt = "2026-02-01T00:00:00Z";
  await run("import-answers", { key: "second", file });
  expect((await run("compare", { since: "first" })).pairs).toBe(1);
  const updated = await run("plan", { from: "first" });
  expect(updated.questions).toHaveLength(25);
});
it("fails closed on a changed question or unsupported citation", async () => {
  const file = await example();
  file.questions[0].urls = ["javascript:alert(1)"];
  await expect(run("import-answers", { key: "test", file })).rejects.toThrow();
  file.questions[0].urls = [];
  file.questions[0].question = "Other question";
  await expect(run("import-answers", { key: "test", file })).rejects.toThrow();
  expect((await run("workspace")).history).toHaveLength(0);
});
it("checks local browser origin, address and method before dispatch", () => {
  const headers = {
    host: "127.0.0.1:5999",
    origin: "http://127.0.0.1:5999",
    "x-openpeec": "growth",
    "content-type": "application/json",
  };
  const req = {
    method: "POST",
    headers,
    socket: { remoteAddress: "127.0.0.1" },
  };
  expect(allowed(req)).toBe(true);
  expect(allowed({ ...req, method: "GET" })).toBe(false);
  expect(
    allowed({
      ...req,
      headers: { ...headers, origin: "https://another.example" },
    })
  ).toBe(false);
  expect(allowed({ ...req, socket: { remoteAddress: "192.168.10.2" } })).toBe(
    false
  );
});
it("rejects ambiguous collection and drafting flags before any calls", async () => {
  for (const args of [
    ["measure", domain],
    ["measure", domain, "--key", "key", "--dry-run"],
    ["fixes", domain, "--write"],
    ["audit", domain, "--offline", "--scan"],
  ]) {
    expect((await growthCli(args, dir)).code).toBe(2);
  }
});
