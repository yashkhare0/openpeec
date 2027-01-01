import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { convexTest } from "convex-test";
import { beforeEach, expect, it, vi } from "vitest";
import { api } from "../../convex/_generated/api.js";
import schema from "../../convex/schema";
import { connect } from "../openpeec.mjs";
import { collect } from "./collect.mjs";
import { execute } from "./workspace.mjs";

vi.mock("../openpeec.mjs", async (original) => ({
  ...(await original()),
  connect: vi.fn(),
}));
vi.mock("../../runner/analysis-config.mjs", () => ({
  resolveBridgeConfig: async () => ({}),
  isBridgeAvailable: async () => false,
}));

const modules = import.meta.glob("../../convex/**/*.ts");
const profile = {
  brand: "Example",
  domain: "example.com",
  questions: [
    { text: "What is Example?", branded: true },
    {
      text: "Which editor should I buy?",
      branded: false,
      words: "buyer",
      intent: "recommendation",
    },
  ],
};
const providers = ["openai", "google-ai-mode"];
const original = { key: "first", providers };
let db;
beforeEach(() => {
  db = convexTest(schema, modules);
  connect.mockReset().mockResolvedValue(db);
});

it("previews exact pairs on an empty backend without writes or provider calls", async () => {
  const result = await collect(profile, {
    providers: [...providers, "openai"],
  });
  expect(result).toMatchObject({
    dryRun: true,
    ready: true,
    pairs: 4,
    status: "preview",
    snapshot: null,
  });
  expect(result.providers).toHaveLength(2);
  expect(result.providers[0]).toMatchObject({
    configured: false,
    bootstrap: true,
    runnable: true,
  });
  const invalid = await collect(profile, {
    providers: ["claude"],
    key: "rejected",
  });
  expect(invalid).toMatchObject({ status: "unavailable", ready: false });
  expect(await db.query(api.analytics.listTrackedEntities, {})).toHaveLength(0);
  expect(await db.query(api.analytics.listProviders, {})).toHaveLength(0);
});

it("names the blocked service in a mixed provider preview", async () => {
  const preview = await collect(profile, { providers }, async (command) =>
    command === "status"
      ? {
          providers: [
            { slug: "openai", active: true, latestStatus: "success" },
            {
              slug: "google-ai-mode",
              name: "Google AI Mode",
              active: true,
              latestStatus: "blocked",
            },
          ],
        }
      : []
  );
  expect(preview.hints).toEqual([
    "Google AI Mode blocked its last request. Check access before collecting.",
  ]);
});

it("refuses a stale browser preview before writing any questions", async () => {
  const { selection } = await collect(profile, { providers, dryRun: true });
  await expect(
    collect(
      { ...profile, questions: profile.questions.slice(0, 1) },
      { ...original, selection }
    )
  ).rejects.toThrow("Preview the run again");
  expect(await db.query(api.analytics.listTrackedEntities, {})).toHaveLength(0);
});

it("splits large selections and replays a stable key without unrelated or duplicate jobs", async () => {
  await db.mutation(api.agent.track, {
    name: "Example",
    domain: "example.com",
    questions: [{ text: "Unrelated", branded: false }],
  });
  const many = {
    ...profile,
    questions: Array.from({ length: 26 }, (_, i) => ({
      text: "Editor " + i + "?",
      branded: false,
    })),
  };
  const result = await collect(many, original);
  expect(result.status).toBe("pending");
  expect(result.batches.map((b) => [b.key, b.pairs])).toEqual([
    ["first", 50],
    ["first.2", 2],
  ]);
  expect(result.snapshot.summary).toMatchObject({ total: 52, pending: 52 });
  expect(result.snapshot.rows.some((r) => r.prompt === "Unrelated")).toBe(
    false
  );
  const replay = await collect(many, {
    ...original,
    providers: [...providers].reverse(),
  });
  expect(replay.batches.every((b) => b.reused)).toBe(true);
  expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
    52
  );
});

it("retains raw evidence and pending jobs while retrying only failed pairs", async () => {
  const { snapshot } = await collect(profile, original);
  const [blocked, answered] = snapshot.rows;
  await db.run(async (ctx) => {
    await ctx.db.patch(blocked.id, { status: "blocked" });
    await ctx.db.patch(answered.id, {
      status: "success",
      responseText: "Saved answer, analysis missing.",
    });
  });
  const retry = { providers, key: "second", retryOf: "first" };
  const preview = await collect(profile, { ...retry, dryRun: true });
  expect(preview.pairs).toBe(1);
  expect(preview.batches[0]).toMatchObject({
    promptIds: [blocked.promptId],
    providers: [blocked.provider],
  });
  expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
    2
  );
  const updated = await collect(profile, retry);
  expect(updated.snapshot.rows).toHaveLength(4);
  expect(updated.snapshot.answers).toMatchObject([
    { id: answered.id, answer: "Saved answer, analysis missing." },
  ]);
  expect(
    updated.snapshot.rows.find((r) => r.id === answered.id).retryAnalysis
  ).toEqual(["retry-analysis", answered.id]);
  expect(updated.snapshot.rows.some((r) => r.id === blocked.id)).toBe(false);
  const resumed = await collect(profile, { ...retry, resume: true });
  expect(resumed.snapshot.rows).toEqual(updated.snapshot.rows);
  expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
    3
  );
});

it("rejects ambiguous requests before a write and shows an offline preview", async () => {
  await expect(collect(profile, { providers, dryRun: false })).rejects.toThrow(
    /key/
  );
  await expect(
    collect(profile, { ...original, retryOf: "first" })
  ).rejects.toThrow(/different/);
  const offline = await collect(profile, { providers }, async () => {
    throw new Error("Offline");
  });
  expect(offline).toMatchObject({
    ready: false,
    status: "unavailable",
    issues: expect.arrayContaining(["Offline"]),
    pairs: 4,
  });
  expect(connect).not.toHaveBeenCalled();
});

it("refreshes a pending workspace measurement and its evidence without extra browser jobs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "growth-measure-"));
  const run = (command, options = {}) =>
    execute(command, { domain: profile.domain, ...options }, dir);
  try {
    await run("plan", { profile });
    const queued = await run("measure", original);
    expect(queued.status).toBe("pending");
    const workspace = await run("workspace");
    expect(workspace.summary).toMatchObject({ total: 4, answers: 0 });
    const saved = workspace.rows.find((r) => r.intent === "recommendation");
    expect(saved.words).toBe("buyer");
    await db.run(async (ctx) => {
      for (const row of workspace.rows)
        await ctx.db.patch(
          row.id,
          row.id === saved.id
            ? { status: "success", responseText: "My top pick is Example." }
            : { status: "blocked" }
        );
    });
    const refreshed = await run("measure", { key: original.key, resume: true });
    expect(refreshed).toMatchObject({
      status: "partial",
      summary: { answers: 1, total: 4 },
    });
    const updated = await run("workspace");
    expect(updated.history).toHaveLength(1);
    expect(updated.summary.answers).toBe(1);
    expect((await run("evidence", { id: saved.id })).answer).toBe(
      "My top pick is Example."
    );
    expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
      0
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("retries one provider, preserving other evidence, reviews and the exact retry selection", async () => {
  const dir = mkdtempSync(join(tmpdir(), "growth-selective-"));
  const run = (command, options = {}) =>
    execute(command, { domain: profile.domain, ...options }, dir);
  try {
    await run("plan", { profile });
    await run("measure", original);
    const { rows } = await run("workspace");
    const saved = rows.find(
      (r) => r.provider === "google-ai-mode" && !r.branded
    );
    const missed = rows.find((r) => r.provider === "openai");
    await db.run(async (ctx) => {
      for (const row of rows) {
        if (row.id === saved.id)
          await ctx.db.patch(row.id, {
            status: "success",
            responseText: "My top pick is Example.",
          });
        else if (row.provider === "google-ai-mode" || row.id === missed.id)
          await ctx.db.patch(row.id, { status: "blocked" });
      }
    });
    await run("measure", { key: original.key, resume: true });
    await run("review", {
      id: saved.id,
      recommended: ["Example"],
      verdict: "recommended",
    });
    const retry = { retryOf: original.key, providers: ["openai"] };
    const preview = await run("measure", { ...retry, dryRun: true });
    expect(preview.pairs).toBe(1);
    expect(preview.batches[0].providers).toEqual(["openai"]);
    await expect(
      run("measure", { ...retry, providers: ["mistral"], dryRun: true })
    ).rejects.toThrow(/original measurement/);
    await run("measure", { ...retry, key: "repair" });
    const other = rows.find(
      (r) => r.provider === "openai" && r.id !== missed.id
    );
    await db.run((ctx) => ctx.db.patch(other.id, { status: "failed" }));
    const resumed = await run("measure", { key: "repair", resume: true });
    expect(resumed.pairs).toBe(1);
    expect(resumed.summary).toMatchObject({
      total: 4,
      answers: 1,
      reviewed: 1,
    });
    const repaired = (await run("workspace", { at: "repair" })).rows.find(
      (row) =>
        row.provider === missed.provider && row.promptId === missed.promptId
    );
    await db.run((ctx) =>
      ctx.db.patch(repaired.id, {
        status: "success",
        responseText: "Try Example.",
      })
    );
    await run("measure", { key: "repair", resume: true });
    await run("review", {
      at: "repair",
      id: repaired.id,
      recommended: ["Example"],
      verdict: "recommended",
    });
    const next = {
      retryOf: "repair",
      providers: ["google-ai-mode"],
      key: "repair-google",
    };
    const second = await run("measure", next);
    expect(second.pairs).toBe(1);
    expect(second.summary).toMatchObject({ total: 4, answers: 2 });
    await run("measure", { key: next.key, resume: true });
    const final = await run("workspace", { at: next.key });
    expect(
      final.rows
        .filter((r) => r.reviewed)
        .map((r) => r.id)
        .sort()
    ).toEqual([saved.id, repaired.id].sort());
    expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
      1
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("does not store a phantom measurement or create jobs when given an unknown key", async () => {
  await collect(profile, original);
  const unknown = await collect(profile, {
    providers,
    key: "missing",
    resume: true,
  });
  expect(unknown).toMatchObject({ status: "unavailable", snapshot: null });
  expect(unknown.issues.length).toBeGreaterThan(0);
  expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
    4
  );
});

it("recovers a lost write acknowledgement by keeping accepted jobs and filling missing batches", async () => {
  const many = {
    ...profile,
    questions: Array.from({ length: 26 }, (_, i) => ({
      text: "Option " + i + "?",
      branded: false,
    })),
  };
  connect.mockResolvedValueOnce({
    query: (ref, args) => db.query(ref, args),
    async mutation(ref, args) {
      const saved = await db.mutation(ref, args);
      if (args.key === original.key) throw new Error("Connection interrupted");
      return saved;
    },
  });
  const interrupted = await collect(many, original);
  expect(interrupted.snapshot.summary).toMatchObject({
    total: 52,
    pending: 50,
    problems: 2,
  });
  expect(interrupted.issues.length).toBeGreaterThan(0);
  const replay = await collect(many, original);
  expect(replay.batches.map((b) => b.reused)).toEqual([true, false]);
  expect(replay.snapshot.summary).toMatchObject({
    total: 52,
    pending: 52,
    problems: 0,
  });
  expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
    52
  );
});

it("only runs a confirmed weekly schedule, reuses its pending key and advances after terminal jobs", async () => {
  const dir = mkdtempSync(join(tmpdir(), "growth-monitor-"));
  const run = (command, options = {}) =>
    execute(command, { domain: profile.domain, ...options }, dir);
  const now = vi.spyOn(Date, "now");
  try {
    await run("plan", { profile });
    const options = { weekly: true, providers };
    expect(await run("monitor", options)).toMatchObject({
      active: false,
      pairs: 4,
    });
    expect((await run("workspace")).schedule).toBeUndefined();
    const scheduled = await run("monitor", { ...options, confirm: true });
    expect(await run("tick")).toBeNull();
    now.mockReturnValue(Date.parse(scheduled.next) + 1000);
    const first = await run("tick");
    expect(first.status).toBe("pending");
    expect((await run("tick")).key).toBe(first.key);
    expect((await db.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(
      4
    );
    const { rows } = await run("workspace");
    await db.run(async (ctx) => {
      for (const row of rows) await ctx.db.patch(row.id, { status: "blocked" });
    });
    expect(await run("tick")).toMatchObject({
      key: first.key,
      status: "partial",
    });
    expect(await run("tick")).toBeNull();
    expect((await run("workspace")).history).toHaveLength(1);
    await run("monitor", { stop: true });
    expect((await run("workspace")).schedule).toBeUndefined();
  } finally {
    now.mockRestore();
    rmSync(dir, { recursive: true, force: true });
  }
});
