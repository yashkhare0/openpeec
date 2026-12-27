/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { api } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");
const setup = {
  name: "Demo Test",
  domain: "example.com",
  questions: [
    { text: "Which editor?", branded: false },
    { text: "What is Demo Test?", branded: true },
  ],
};

test("tracking is atomic, repeatable, and cannot change another entity", async () => {
  const t = convexTest(schema, modules);
  const first = await t.mutation(api.agent.track, setup);
  const again = await t.mutation(api.agent.track, {
    ...setup,
    questions: [
      ...setup.questions,
      { text: " which   EDITOR? ", branded: false },
    ],
  });
  expect(again).toEqual(first);
  expect(first.promptIds).toHaveLength(2);
  expect(
    (await t.query(api.analytics.listProviders, {})).length
  ).toBeGreaterThan(0);
  await expect(
    t.mutation(api.agent.track, { ...setup, domain: "another.com" })
  ).rejects.toThrow();
  await expect(
    t.mutation(api.agent.track, {
      ...setup,
      questions: [
        { text: "new text", branded: false },
        { text: "Which editor?", branded: true },
      ],
    })
  ).rejects.toThrow();
  expect(await t.query(api.analytics.listPrompts, {})).toHaveLength(2);
  expect((await t.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(0);
});

test("one key pins one selection and survives other runs and deletions", async () => {
  const t = convexTest(schema, modules);
  const { entityId, promptIds } = await t.mutation(api.agent.track, setup);
  const providers = ["openai", "google-ai-mode"];
  const args = { entityId, promptIds, providers, key: "baseline" };
  expect(
    (await t.query(api.agent.latest, { entityId, promptIds, providers })).every(
      (r) => r.status === "missing"
    )
  ).toBe(true);
  const batch = await t.mutation(api.agent.start, args);
  expect(batch.runIds).toHaveLength(4);
  expect(
    await t.mutation(api.agent.start, {
      ...args,
      providers: providers.slice().reverse(),
      promptIds: promptIds.slice().reverse(),
    })
  ).toEqual({ ...batch, reused: true });
  await expect(
    t.mutation(api.agent.start, { ...args, providers: ["openai"] })
  ).rejects.toThrow(/different selection/);
  await t.mutation(api.agent.start, { ...args, key: "next" });
  expect((await t.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(8);
  await t.run(async (ctx) => ctx.db.delete(batch.runIds[0]));
  const rows = await t.query(api.agent.results, { key: "baseline" });
  expect(rows.map((r) => r.id)).toEqual(batch.runIds);
  expect(rows[0].status).toBe("deleted");
});

test("batch boundaries reject mixed entities and disabled providers", async () => {
  const t = convexTest(schema, modules);
  const a = await t.mutation(api.agent.track, setup);
  const b = await t.mutation(api.agent.track, {
    ...setup,
    name: "Different",
    domain: "different.com",
  });
  const args = {
    entityId: a.entityId,
    promptIds: b.promptIds,
    key: "example",
    providers: ["openai"],
  };
  await expect(t.mutation(api.agent.start, args)).rejects.toThrow(/belonging/);
  await expect(
    t.mutation(api.agent.start, {
      ...args,
      promptIds: a.promptIds,
      providers: ["not-a-provider"],
    })
  ).rejects.toThrow(/enabled/);
  expect((await t.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(0);
});

test("a completed answer is visible while mention analysis is pending", async () => {
  const t = convexTest(schema, modules);
  const { entityId, promptIds } = await t.mutation(api.agent.track, setup);
  const selection = {
    entityId,
    promptIds: promptIds.slice(0, 1),
    providers: ["openai"],
  };
  const { runIds } = await t.mutation(api.agent.start, {
    ...selection,
    key: "check",
  });
  const runner = "test";
  await t.mutation(api.analytics.claimNextQueuedPromptRunGroup, {
    runner,
    browserEngine: "playwright",
  });
  await t.mutation(api.analytics.completePromptRun, {
    runId: runIds[0],
    runner,
    status: "success",
    finishedAt: Date.now(),
    latencyMs: 12,
    responseText: "Demo Test is an editor.",
    responseSummary: "ok",
    citations: [
      {
        domain: "example.com",
        url: "https://example.com/",
        position: 1,
        type: "docs",
      },
    ],
  });
  const rows = await t.query(api.agent.results, { key: "check" });
  expect(rows).toEqual(await t.query(api.agent.latest, selection));
  expect(rows[0]).toMatchObject({
    status: "success",
    hasAnswer: true,
    analysis: "queued",
    citationCount: 1,
    ownedCitationCount: 1,
    mentionCount: 1,
  });
  expect(rows[0]).not.toHaveProperty("output");
});
