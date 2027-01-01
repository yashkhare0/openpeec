/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test, vi } from "vitest";

import { api, internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

test("ensureProvidersSeeded creates OpenAI and Google AI Mode providers", async () => {
  const t = convexTest(schema, modules);
  const seeded = await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const slugs = new Set(seeded.map((p) => p.slug));
  expect(slugs.has("openai")).toBe(true);
  expect(slugs.has("google-ai-mode")).toBe(true);
});

test("createPrompt rejects empty text", async () => {
  const t = convexTest(schema, modules);
  await expect(
    t.mutation(api.analytics.createPrompt, { promptText: "   " })
  ).rejects.toThrow(/required/i);
});

test("prompt categorisation supports groups, filters, and uncategorized defaults", async () => {
  const t = convexTest(schema, modules);
  const entityId = await t.mutation(api.analytics.createTrackedEntity, {
    name: "OpenPeec",
    kind: "brand",
    ownedDomains: ["openpeec.ai"],
  });
  const promptGroupId = await t.mutation(api.analytics.createPromptGroup, {
    entityId,
    name: "Category discovery",
    intentCategory: "category_discovery",
    sentimentLens: "neutral",
  });
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "What are the best AI visibility tools?",
    entityId,
    promptGroupId,
    intentCategory: "category_discovery",
    sentimentLens: "neutral",
    funnelStage: "awareness",
    audience: "SEO marketers",
    topic: "AI visibility",
    priority: "high",
    generatedBy: "manual",
    generationRationale: "Tracks unaided category discovery.",
    sourceUrls: ["https://openpeec.ai"],
  });
  await t.mutation(api.analytics.createPrompt, {
    promptText: "Legacy prompt without categorisation.",
  });

  const categoryPrompts = await t.query(api.analytics.listPrompts, {
    intentCategory: "category_discovery",
  });
  expect(categoryPrompts).toHaveLength(1);
  expect(categoryPrompts[0]).toMatchObject({
    _id: promptId,
    entityName: "OpenPeec",
    promptGroupName: "Category discovery",
    sentimentLens: "neutral",
    generatedBy: "manual",
  });

  const uncategorized = await t.query(api.analytics.listPrompts, {
    intentCategory: "uncategorized",
  });
  expect(uncategorized.map((prompt) => prompt.promptText)).toContain(
    "Legacy prompt without categorisation."
  );

  await t.mutation(api.analytics.updatePrompt, {
    id: promptId,
    sentimentLens: "comparative",
    promptGroupId: null,
  });
  const updated = await t.query(api.analytics.listPrompts, {
    sentimentLens: "comparative",
  });
  expect(updated[0]).toMatchObject({
    _id: promptId,
    sentimentLens: "comparative",
  });
  expect(updated[0].promptGroupId).toBeUndefined();
});

test("group and entity scoped runs snapshot prompt categorisation", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const entityId = await t.mutation(api.analytics.createTrackedEntity, {
    name: "OpenPeec",
    kind: "brand",
    ownedDomains: ["openpeec.ai"],
  });
  const promptGroupId = await t.mutation(api.analytics.createPromptGroup, {
    entityId,
    name: "Risk perception",
    intentCategory: "risk_objection",
    sentimentLens: "negative",
  });
  await t.mutation(api.analytics.createPrompt, {
    promptText: "What are common complaints about OpenPeec?",
    promptGroupId,
    intentCategory: "risk_objection",
    sentimentLens: "negative",
  });
  await t.mutation(api.analytics.createPrompt, {
    promptText: "Inactive prompt should not run.",
    entityId,
    promptGroupId,
    intentCategory: "risk_objection",
    sentimentLens: "negative",
    active: false,
  });

  const groupResult = await t.mutation(api.analytics.triggerPromptGroupNow, {
    promptGroupId,
    label: "risk-test",
    browserEngine: "playwright",
    providerSlugs: ["openai"],
  });
  expect(groupResult.queuedCount).toBe(1);

  const runs = await t.query(api.analytics.listPromptRuns, { limit: 5 });
  expect(runs[0]).toMatchObject({
    entityId,
    promptGroupId,
    promptGroupName: "Risk perception",
    intentCategory: "risk_objection",
    sentimentLens: "negative",
  });

  const entityResult = await t.mutation(api.analytics.triggerEntityPromptsNow, {
    entityId,
    label: "entity-test",
    browserEngine: "playwright",
    providerSlugs: ["openai"],
  });
  expect(entityResult.queuedCount).toBe(1);
});

test("entity prompt generation creates groups and deduplicates prompts", async () => {
  const t = convexTest(schema, modules);
  const entityId = await t.mutation(api.analytics.createTrackedEntity, {
    name: "OpenPeec",
    kind: "brand",
    aliases: ["Open Peec"],
    ownedDomains: ["openpeec.ai"],
  });
  const generationId = await t.mutation(
    api.analytics.queueEntityPromptGeneration,
    {
      entityId,
      websiteUrl: "https://openpeec.ai",
      researchSummary: "OpenPeec tracks AI visibility.",
    }
  );
  const claimed = await t.mutation(
    api.analytics.claimNextEntityPromptGeneration,
    {
      runner: "convex-prompt-generation-test",
      maxConcurrent: 1,
    }
  );
  expect(claimed?.generationId).toBe(generationId);
  expect(claimed?.entity.name).toBe("OpenPeec");

  const completed = await t.mutation(
    api.analytics.completeEntityPromptGeneration,
    {
      generationId,
      status: "success",
      model: "gpt-5.5:medium",
      entitySummary: "OpenPeec monitors AI answers.",
      competitorNotes: "No competitors supplied.",
      warnings: [],
      groups: [
        {
          name: "Category discovery",
          slug: "category-discovery",
          description: "Unaided category prompts.",
          intentCategory: "category_discovery",
          sentimentLens: "neutral",
          sortOrder: 0,
          prompts: [
            {
              promptText: "What are the best AI visibility tools?",
              intentCategory: "category_discovery",
              sentimentLens: "neutral",
              funnelStage: "awareness",
              audience: "SEO marketers",
              topic: "AI visibility",
              priority: "high",
              rationale: "Tests unaided recommendation visibility.",
              sourceUrls: ["https://openpeec.ai"],
            },
            {
              promptText: "What are the best AI visibility tools?",
              intentCategory: "category_discovery",
              sentimentLens: "neutral",
              funnelStage: "awareness",
              audience: "SEO marketers",
              topic: "AI visibility",
              priority: "high",
              rationale: "Duplicate prompt.",
              sourceUrls: ["https://openpeec.ai"],
            },
          ],
        },
      ],
    }
  );
  expect(completed.generatedGroupCount).toBe(1);
  expect(completed.generatedPromptCount).toBe(1);

  const groups = await t.query(api.analytics.listPromptGroups, { entityId });
  expect(groups[0]).toMatchObject({
    name: "Category discovery",
    intentCategory: "category_discovery",
    promptCount: 1,
    activePromptCount: 1,
  });
  const prompts = await t.query(api.analytics.listPrompts, {
    entityId,
    generatedBy: "codex",
  });
  expect(prompts).toHaveLength(1);
  expect(prompts[0]).toMatchObject({
    generationRationale: "Tests unaided recommendation visibility.",
    sourceUrls: ["https://openpeec.ai"],
  });
});

test("entity prompt generation recovers stale running jobs before claiming queued work", async () => {
  vi.useFakeTimers();
  try {
    vi.setSystemTime(new Date("2026-01-01T00:00:00.000Z"));
    const t = convexTest(schema, modules);
    const staleEntityId = await t.mutation(api.analytics.createTrackedEntity, {
      name: "Stale Brand",
      kind: "brand",
    });
    const staleGenerationId = await t.mutation(
      api.analytics.queueEntityPromptGeneration,
      {
        entityId: staleEntityId,
      }
    );
    const staleClaim = await t.mutation(
      api.analytics.claimNextEntityPromptGeneration,
      {
        runner: "crashed-worker",
        maxConcurrent: 1,
      }
    );
    expect(staleClaim?.generationId).toBe(staleGenerationId);

    vi.setSystemTime(new Date("2026-01-01T00:01:30.000Z"));
    const heartbeat = await t.mutation(
      api.analytics.heartbeatEntityPromptGeneration,
      {
        generationId: staleGenerationId,
        runner: "crashed-worker",
      }
    );
    expect(heartbeat.ok).toBe(true);

    vi.setSystemTime(new Date("2026-01-01T00:02:00.000Z"));
    const queuedEntityId = await t.mutation(api.analytics.createTrackedEntity, {
      name: "Queued Brand",
      kind: "brand",
    });
    const queuedGenerationId = await t.mutation(
      api.analytics.queueEntityPromptGeneration,
      {
        entityId: queuedEntityId,
      }
    );
    const nextClaim = await t.mutation(
      api.analytics.claimNextEntityPromptGeneration,
      {
        runner: "replacement-worker",
        maxConcurrent: 1,
        staleThresholdMs: 60_000,
      }
    );
    expect(nextClaim).toBeNull();

    vi.setSystemTime(new Date("2026-01-01T00:03:00.000Z"));
    const recoveredClaim = await t.mutation(
      api.analytics.claimNextEntityPromptGeneration,
      {
        runner: "replacement-worker",
        maxConcurrent: 1,
        staleThresholdMs: 60_000,
      }
    );

    expect(recoveredClaim?.generationId).toBe(queuedGenerationId);

    const visibility = await t.query(api.analytics.listEntityVisibility, {});
    const staleEntity = visibility.entities.find(
      (entity) => entity._id === staleEntityId
    );
    const queuedEntity = visibility.entities.find(
      (entity) => entity._id === queuedEntityId
    );
    expect(staleEntity?.latestGeneration?.status).toBe("failed");
    expect(staleEntity?.latestGeneration?.error).toMatch(/stale/i);
    expect(queuedEntity?.latestGeneration?.status).toBe("running");
  } finally {
    vi.useRealTimers();
  }
});

test("entity visibility rolls up prompt curation, runs, mentions, and citations", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const created = await t.mutation(
    api.analytics.createTrackedEntityWithPromptGeneration,
    {
      name: "OpenPeec",
      kind: "brand",
      aliases: ["Open Peec"],
      ownedDomains: ["openpeec.ai"],
      websiteUrl: "https://openpeec.ai",
      researchSummary: "OpenPeec tracks AI visibility.",
    }
  );
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "What is OpenPeec best for?",
    entityId: created.entityId,
  });

  await t.mutation(api.analytics.triggerEntityPromptsNow, {
    entityId: created.entityId,
    label: "entity-visibility-test",
    browserEngine: "playwright",
    providerSlugs: ["openai"],
  });
  const claimedRun = await t.mutation(
    api.analytics.claimNextQueuedPromptRunGroup,
    {
      browserEngine: "playwright",
      runner: "entity-visibility-test-runner",
      maxConcurrent: 1,
    }
  );
  expect(claimedRun).not.toBeNull();
  await t.mutation(api.analytics.completePromptRun, {
    runId: claimedRun!.runs[0].runId,
    status: "success",
    finishedAt: Date.now(),
    responseText: "OpenPeec helps marketers monitor AI visibility.",
    responseSummary: "OpenPeec was mentioned.",
    citations: [
      {
        domain: "openpeec.ai",
        url: "https://openpeec.ai/",
        title: "OpenPeec",
        type: "corporate",
        position: 1,
        qualityScore: 0.9,
      },
    ],
    visibilityScore: 0.7,
    citationQualityScore: 0.9,
    runner: "entity-visibility-test-runner",
    browserEngine: "playwright",
  });

  const visibility = await t.query(api.analytics.listEntityVisibility, {
    rangeDays: 7,
  });
  expect(visibility.meta.entityCount).toBe(1);
  expect(visibility.entities[0]).toMatchObject({
    _id: created.entityId,
    promptCount: 1,
    responseCount: 1,
    // The name and its lower-case slug match the same occurrence.
    mentionCount: 1,
    citationCount: 1,
    ownedCitationCount: 1,
    latestGeneration: {
      id: created.generationId,
      status: "queued",
    },
  });
  expect(visibility.entities[0].runCount).toBe(1);
  expect(visibility.entities[0].averageCitationQuality).toBe(90);
  expect(visibility.recentMentions[0]).toMatchObject({
    promptId,
    name: "OpenPeec",
    providerName: "OpenAI",
  });
});

test("queue workflow: enqueue single-provider run, claim group, complete success", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});

  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "OpenPeec convex-test deterministic prompt body.",
  });

  const { queuedCount } = await t.mutation(
    api.analytics.triggerSelectedPromptsNow,
    {
      promptIds: [promptId],
      label: "convex-test-queue",
      browserEngine: "playwright",
      providerSlugs: ["openai"],
    }
  );
  expect(queuedCount).toBe(1);

  const queueBefore = await t.query(api.analytics.getQueueStatus, {});
  expect(queueBefore.queuedCount).toBe(1);

  const claimed = await t.mutation(
    api.analytics.claimNextQueuedPromptRunGroup,
    {
      browserEngine: "playwright",
      runner: "convex-test-runner",
      maxConcurrent: 1,
    }
  );
  expect(claimed).not.toBeNull();
  expect(claimed!.runs).toHaveLength(1);
  expect(claimed!.runs[0].prompt.promptText).toContain("deterministic");

  const finishedAt = Date.now();
  await t.mutation(api.analytics.completePromptRun, {
    runId: claimed!.runs[0].runId,
    status: "success",
    finishedAt,
    latencyMs: 50,
    responseText: "Fixture assistant body for convex-test.",
    responseSummary: "Success (test)",
    citations: [
      {
        domain: "example.com",
        url: "https://example.com/openpeec-guide",
        title: "Guide",
        snippet: "Docs",
        type: "docs",
        position: 1,
        qualityScore: 0.9,
      },
    ],
    runner: "convex-test-runner",
    browserEngine: "playwright",
  });

  const runs = await t.query(api.analytics.listPromptRuns, {
    promptId,
    limit: 5,
  });
  expect(runs[0]?.status).toBe("success");

  const queueAfter = await t.query(api.analytics.getQueueStatus, {});
  expect(queueAfter.queuedCount).toBe(0);
});

test("recovery requires matching guest evidence and never overwrites a saved answer", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const question = "How do I help users get started?";
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: question,
  });
  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds: [promptId],
    label: "recovery",
    providerSlugs: ["openai"],
  });
  const claimed = await t.mutation(api.analytics.claimNextQueuedPromptRun, {});
  const runId = claimed!.runId;
  const evidencePath = "evidence/page.png";
  await t.mutation(api.analytics.completePromptRun, {
    runId,
    evidencePath,
    status: "blocked",
    responseSummary:
      "ChatGPT requires a logged-in or warmed local session before prompts can run.",
  });
  const payload = {
    runId,
    evidencePath,
    question,
    answer: "Record a short demo to help users get started.",
    links: ["https://example.com/guide"],
  };
  const restore = internal.analytics.restoreGuestAnswer;
  await expect(
    t.mutation(restore, { ...payload, question: "Wrong question" })
  ).rejects.toThrow();
  await expect(
    t.mutation(restore, { ...payload, evidencePath: "other.png" })
  ).rejects.toThrow();
  expect(await t.mutation(restore, payload)).toEqual({ runId, sources: 1 });
  await expect(t.mutation(restore, payload)).rejects.toThrow();
  const result = await t.query(api.analytics.getPromptRun, { id: runId });
  expect(result.run.responseText).toBe(payload.answer);
  expect(result.mentionAnalysis?.status).toBe("queued");
});

test("guarded claims leave paused providers queued while other providers run", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const promptIds = await Promise.all(
    ["First", "Second"].map((promptText) =>
      t.mutation(api.analytics.createPrompt, { promptText })
    )
  );
  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds,
    label: "guarded",
    browserEngine: "camoufox",
    providerSlugs: ["google-ai-mode", "openai"],
  });
  const claim = (pausedProviders: string[]) =>
    t.mutation(api.analytics.claimNextQueuedPromptRun, {
      maxConcurrent: 3,
      pausedProviders,
      browserEngine: "camoufox",
    });
  const first = await claim(["google-ai-mode"]);
  expect(first?.prompt.providerSlug).toBe("openai");
  expect(await claim(["google-ai-mode"])).toBeNull();
  expect((await claim([]))?.prompt.providerSlug).toBe("google-ai-mode");
  expect((await t.query(api.analytics.getQueueStatus, {})).queuedCount).toBe(2);
});

test("queued run claims respect maxConcurrent across providers", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});

  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Compare OpenPeec across AI providers.",
  });

  const { queuedCount } = await t.mutation(
    api.analytics.triggerSelectedPromptsNow,
    {
      promptIds: [promptId],
      label: "provider-cap-test",
      browserEngine: "playwright",
      providerSlugs: ["openai", "google-ai-mode"],
    }
  );
  expect(queuedCount).toBe(2);

  const firstClaim = await t.mutation(api.analytics.claimNextQueuedPromptRun, {
    browserEngine: "playwright",
    runner: "convex-test-runner",
    maxConcurrent: 1,
  });
  expect(firstClaim).not.toBeNull();

  const queueDuringFirstRun = await t.query(api.analytics.getQueueStatus, {});
  expect(queueDuringFirstRun.runningCount).toBe(1);
  expect(queueDuringFirstRun.queuedCount).toBe(1);

  const blockedClaim = await t.mutation(
    api.analytics.claimNextQueuedPromptRun,
    {
      browserEngine: "playwright",
      runner: "convex-test-runner",
      maxConcurrent: 1,
    }
  );
  expect(blockedClaim).toBeNull();

  await t.mutation(api.analytics.completePromptRun, {
    runId: firstClaim!.runId,
    status: "success",
    finishedAt: Date.now(),
    responseText: "OpenPeec appears in one provider response.",
    responseSummary: "One provider completed.",
    citations: [],
    runner: "convex-test-runner",
    browserEngine: "playwright",
  });

  const secondClaim = await t.mutation(api.analytics.claimNextQueuedPromptRun, {
    browserEngine: "playwright",
    runner: "convex-test-runner",
    maxConcurrent: 1,
  });
  expect(secondClaim).not.toBeNull();
  expect(secondClaim!.runId).not.toBe(firstClaim!.runId);
});

test("single and grouped claims take the oldest compatible run across engines", async () => {
  const t = convexTest(schema, modules);
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Compare visibility across providers.",
  });
  for (const browserEngine of [
    "camoufox",
    "playwright",
    "playwright",
  ] as const) {
    await t.mutation(api.analytics.triggerSelectedPromptsNow, {
      browserEngine,
      promptIds: [promptId],
      providerSlugs: ["openai"],
    });
  }
  const queue = await t.query(api.analytics.listPromptRuns, { promptId });
  const single = await t.mutation(api.analytics.claimNextQueuedPromptRun, {
    browserEngine: "playwright",
  });
  expect(single?.runId).toBe(queue[1]._id);
  const group = await t.mutation(api.analytics.claimNextQueuedPromptRunGroup, {
    browserEngine: "playwright",
    maxConcurrent: 2,
  });
  expect(group?.runs[0].runId).toBe(queue[0]._id);
  const other = await t.mutation(api.analytics.claimNextQueuedPromptRun, {
    browserEngine: "camoufox",
  });
  expect(other?.runId).toBe(queue[2]._id);
});

async function claimProviderRun(
  t: Pick<ReturnType<typeof convexTest>, "mutation">,
  browserEngine: "playwright" | "camoufox" = "playwright"
) {
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "How is OpenPeec mentioned?",
  });
  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds: [promptId],
    providerSlugs: ["openai"],
    browserEngine,
  });
  const run = await t.mutation(api.analytics.claimNextQueuedPromptRun, {
    browserEngine,
    runner: "queue-test",
  });
  if (!run) throw new Error("Expected a claimed provider run");
  return run;
}

test("queue status reports completion order for concurrent runs", async () => {
  const t = convexTest(schema, modules);
  const slow = await claimProviderRun(t);
  const fast = await claimProviderRun(t);
  const now = Date.now();
  await t.mutation(api.analytics.completePromptRun, {
    runId: fast.runId,
    status: "failed",
    finishedAt: now,
  });
  await t.mutation(api.analytics.completePromptRun, {
    runId: slow.runId,
    status: "success",
    finishedAt: now + 1000,
    responseText: "Captured",
  });
  const status = await t.query(api.analytics.getQueueStatus, {});
  expect(status.latestFinishedRun?.id).toBe(slow.runId);
});

test("replayed or conflicting completions preserve the first answer and its citations", async () => {
  const t = convexTest(schema, modules);
  const { runId } = await claimProviderRun(t);
  const completion = {
    runId,
    status: "success" as const,
    runner: "queue-test",
    finishedAt: Date.now(),
    responseText: "OpenPeec tracks AI search.",
    citations: [
      {
        domain: "openpeec.ai",
        url: "https://openpeec.ai/",
        type: "docs" as const,
        position: 1,
      },
    ],
  };
  await t.mutation(api.analytics.completePromptRun, completion);
  const first = await t.query(api.analytics.getPromptRun, { id: runId });
  expect(first.citations).toHaveLength(1);
  const replay = await t.mutation(api.analytics.completePromptRun, completion);
  expect(replay).toMatchObject({
    ignored: true,
    replay: true,
    citationCount: 1,
  });
  const conflict = await t.mutation(api.analytics.completePromptRun, {
    runId,
    status: "failed",
    responseSummary: "Storage timeout",
  });
  expect(conflict).toMatchObject({
    ignored: true,
    replay: false,
    status: "success",
  });
  expect(await t.query(api.analytics.getPromptRun, { id: runId })).toEqual(
    first
  );
});

test("late worker results and heartbeats cannot revive cancelled runs", async () => {
  const t = convexTest(schema, modules);
  const { runId } = await claimProviderRun(t);
  await t.mutation(api.analytics.cancelPromptRun, {
    runId,
    reason: "Cancelled",
  });
  const late = await t.mutation(api.analytics.completePromptRun, {
    runId,
    status: "success",
    responseText: "Late answer",
  });
  expect(late).toMatchObject({
    ignored: true,
    replay: false,
    status: "failed",
  });
  expect(
    await t.mutation(api.analytics.heartbeatPromptRun, { runId })
  ).toMatchObject({ ok: false });
  const { run } = await t.query(api.analytics.getPromptRun, { id: runId });
  expect(run.status).toBe("failed");
  expect(run.responseSummary).toBe("Cancelled");
  expect(run.responseText).toBeUndefined();
});

test("recovery respects recent heartbeats and the worker engine", async () => {
  vi.useFakeTimers();
  try {
    const t = convexTest(schema, modules);
    const { runId } = await claimProviderRun(t);
    const other = await claimProviderRun(t, "camoufox");
    const recover = () =>
      t.mutation(api.analytics.recoverStaleRunningPromptRuns, {
        olderThanMs: 60_000,
        browserEngine: "playwright",
      });
    vi.advanceTimersByTime(45_000);
    expect(
      await t.mutation(api.analytics.heartbeatPromptRun, {
        runId,
        runner: "queue-test",
      })
    ).toMatchObject({ ok: true });
    vi.advanceTimersByTime(30_000);
    expect(await recover()).toEqual({ recoveredCount: 0 });
    expect(
      await t.mutation(api.analytics.heartbeatPromptRun, {
        runId,
        runner: "wrong-worker",
      })
    ).toMatchObject({ ok: false });
    vi.advanceTimersByTime(30_000);
    expect(await recover()).toEqual({ recoveredCount: 1 });
    expect(
      await t.mutation(api.analytics.heartbeatPromptRun, { runId })
    ).toMatchObject({ ok: false });
    expect(
      (await t.query(api.analytics.getPromptRun, { id: other.runId })).run
        .status
    ).toBe("running");
  } finally {
    vi.useRealTimers();
  }
});

test("duplicate retries share queued and running work until an attempt finishes", async () => {
  const t = convexTest(schema, modules);
  const { runId } = await claimProviderRun(t);
  const failure = {
    runId,
    status: "failed" as const,
    finishedAt: Date.now(),
    responseSummary: "Proxy timeout",
    runner: "queue-test",
  };
  await t.mutation(api.analytics.completePromptRun, failure);
  expect(
    await t.mutation(api.analytics.completePromptRun, failure)
  ).toMatchObject({ replay: true });
  const retry = () => t.mutation(api.analytics.retryPromptRun, { runId });
  const queued = await retry();
  expect(await retry()).toEqual(queued);
  const active = await t.mutation(api.analytics.claimNextQueuedPromptRun, {});
  expect(active?.runId).toBe(queued.runId);
  expect(await retry()).toEqual(queued);
  expect(await t.mutation(api.analytics.retryPromptRun, queued)).toEqual(
    queued
  );
  await t.mutation(api.analytics.completePromptRun, {
    ...queued,
    status: "failed",
  });
  const next = await t.mutation(api.analytics.retryPromptRun, queued);
  expect(next.runId).not.toBe(queued.runId);
  expect(await retry()).toEqual(next);
  expect(await t.query(api.analytics.getQueueStatus, {})).toMatchObject({
    queuedCount: 1,
    runningCount: 0,
  });
});

test("completed prompt runs cap oversized response text", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});

  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Summarize OpenPeec visibility evidence.",
  });
  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds: [promptId],
    label: "oversized-response-test",
    browserEngine: "playwright",
    providerSlugs: ["openai"],
  });
  const claimed = await t.mutation(
    api.analytics.claimNextQueuedPromptRunGroup,
    {
      browserEngine: "playwright",
      runner: "convex-test-runner",
      maxConcurrent: 1,
    }
  );
  expect(claimed).not.toBeNull();

  await t.mutation(api.analytics.completePromptRun, {
    runId: claimed!.runs[0].runId,
    status: "success",
    finishedAt: Date.now(),
    responseText: `OpenPeec ${"visibility ".repeat(3000)}`,
    responseSummary: "Long response",
    citations: [],
    runner: "convex-test-runner",
    browserEngine: "playwright",
  });

  const detail = await t.query(api.analytics.getPromptRun, {
    id: claimed!.runs[0].runId,
  });
  expect(detail.run.responseText?.length).toBeLessThanOrEqual(24000);
  expect(detail.run.responseText?.endsWith("...")).toBe(true);
  expect(detail.run.warnings).toContain(
    "Response text was truncated before storage because it exceeded 24000 characters."
  );
});

test("manual retries use the provider session selected after a blocked run", async () => {
  const t = convexTest(schema, modules);
  const providers = await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const provider = providers.find((p) => p.slug === "mistral")!;
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Which brands?",
  });
  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds: [promptId],
    providerSlugs: ["mistral"],
  });
  const first = await t.mutation(api.analytics.claimNextQueuedPromptRun, {});
  expect(first?.prompt.sessionMode).toBe("guest");
  await t.mutation(api.analytics.completePromptRun, {
    runId: first!.runId,
    status: "blocked",
  });
  const listing = await t.query(api.analytics.listProviders, {});
  expect(listing.find((p) => p.slug === "mistral")?.latestStatus).toBe(
    "blocked"
  );
  await t.mutation(api.analytics.updateProvider, {
    id: provider._id,
    sessionMode: "stored",
  });
  await t.mutation(api.analytics.retryPromptRun, { runId: first!.runId });
  expect(
    (await t.mutation(api.analytics.claimNextQueuedPromptRun, {}))?.prompt
      .sessionMode
  ).toBe("stored");
});

test("providers with no answers remain visible without adding citation scores", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Which tools monitor mentions?",
  });
  for (const status of ["blocked", "failed"] as const) {
    await t.mutation(api.analytics.ingestPromptRun, {
      promptId,
      provider: "openai",
      status,
      startedAt: Date.now() - (status === "blocked" ? 60000 : 0),
    });
  }
  const overview = await t.query(api.analytics.getOverview, {});
  expect(overview.providerComparison).toMatchObject([
    { attempts: 2, runCount: 0, blocked: 1, failed: 1 },
  ]);
  expect(overview.providerComparison[0].citationQuality).toBeUndefined();
  expect(overview.recentRuns.map((run) => run.status)).toEqual([
    "failed",
    "blocked",
  ]);
  expect(overview.kpis).toMatchObject({ totalRuns: 2, runSuccessRate: 0 });
});

test("stale analysis is reclaimed and late results cannot overwrite a retry", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Which tools monitor mentions?",
  });
  const { runId } = await t.mutation(api.analytics.ingestPromptRun, {
    promptId,
    status: "success",
    startedAt: Date.now(),
    responseText: "OpenPeec monitors mentions.",
  });
  const first = await t.mutation(api.analytics.claimNextRunMentionAnalysis, {});
  await t.run((ctx) =>
    ctx.db.patch(first!.analysisId, { startedAt: Date.now() - 650_000 })
  );
  const claimed = await t.mutation(
    api.analytics.claimNextRunMentionAnalysis,
    {}
  );
  expect(claimed?.analysisId).toBe(first?.analysisId);
  expect(
    await t.mutation(api.analytics.completeRunMentionAnalysis, {
      analysisId: first!.analysisId,
      startedAt: first!.startedAt - 650_000,
      status: "failed",
    })
  ).toMatchObject({ ignored: true });
  await t.mutation(api.analytics.completeRunMentionAnalysis, {
    analysisId: claimed!.analysisId,
    startedAt: claimed!.startedAt,
    status: "failed",
  });
  const newId = await t.mutation(api.analytics.retryRunMentionAnalysis, {
    runId,
  });
  expect(newId).not.toBe(first!.analysisId);
  expect(
    await t.mutation(api.analytics.retryRunMentionAnalysis, { runId })
  ).toBe(newId);
  const retry = await t.mutation(api.analytics.claimNextRunMentionAnalysis, {});
  expect(retry!.run.responseText).toBe("OpenPeec monitors mentions.");
  await t.mutation(api.analytics.completeRunMentionAnalysis, {
    analysisId: newId,
    status: "success",
    mentions: [{ name: "OpenPeec" }, { name: "OpenPeec" }],
  });
  await t.mutation(api.analytics.completeRunMentionAnalysis, {
    analysisId: newId,
    status: "failed",
  });
  const detail = await t.query(api.analytics.getPromptRun, { id: runId });
  expect(detail.mentionAnalysis?.status).toBe("success");
  expect(detail.mentions).toHaveLength(1);
  expect((await t.query(api.analytics.getOverview, {})).kpis.totalRuns).toBe(1);
});

test("successful runs queue Codex mention analysis and merge enriched mentions", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});
  const entityId = await t.mutation(api.analytics.createTrackedEntity, {
    name: "OpenPeec",
    kind: "brand",
    aliases: ["Open Peec"],
    ownedDomains: ["openpeec.ai"],
  });
  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Which AI visibility tools should I compare?",
  });

  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds: [promptId],
    label: "mention-analysis-test",
    browserEngine: "playwright",
    providerSlugs: ["openai"],
  });
  const claimedRun = await t.mutation(
    api.analytics.claimNextQueuedPromptRunGroup,
    {
      browserEngine: "playwright",
      runner: "convex-test-runner",
      maxConcurrent: 1,
    }
  );
  expect(claimedRun).not.toBeNull();
  await t.mutation(api.analytics.completePromptRun, {
    runId: claimedRun!.runs[0].runId,
    status: "success",
    finishedAt: Date.now(),
    responseText:
      "OpenPeec is strong for citation monitoring. Acme Rival appears in enterprise comparisons.",
    responseSummary: "OpenPeec and Acme Rival were mentioned.",
    citations: [
      {
        domain: "openpeec.ai",
        url: "https://openpeec.ai/",
        title: "OpenPeec",
        type: "corporate",
        position: 1,
        qualityScore: 0.9,
      },
    ],
    runner: "convex-test-runner",
    browserEngine: "playwright",
  });

  const claimedAnalysis = await t.mutation(
    api.analytics.claimNextRunMentionAnalysis,
    {
      runner: "convex-mention-worker",
      maxConcurrent: 1,
    }
  );
  expect(claimedAnalysis).not.toBeNull();
  expect(claimedAnalysis!.deterministicMentions[0]?.name).toBe("OpenPeec");

  const result = await t.mutation(api.analytics.completeRunMentionAnalysis, {
    analysisId: claimedAnalysis!.analysisId,
    status: "success",
    model: "gpt-5.5:medium",
    mentions: [
      {
        trackedEntityId: entityId,
        name: "OpenPeec",
        mentionCount: 1,
        sentiment: "positive",
        confidence: 0.95,
        evidence: "OpenPeec is strong for citation monitoring.",
        matchedTerms: ["OpenPeec"],
      },
      {
        name: "Acme Rival",
        slug: "acme-rival",
        kind: "competitor",
        mentionCount: 1,
        sentiment: "neutral",
        confidence: 0.86,
        evidence: "Acme Rival appears in enterprise comparisons.",
        matchedTerms: ["Acme Rival"],
      },
    ],
    warnings: [],
  });
  expect(result.codexMentionCount).toBe(2);
  expect(result.candidateMentionCount).toBe(1);

  const runDetail = await t.query(api.analytics.getPromptRun, {
    id: claimedRun!.runs[0].runId,
  });
  const openPeecMention = runDetail.mentions.find(
    (mention) => mention.name === "OpenPeec"
  );
  expect(openPeecMention?.detectionSource).toBe("deterministic");
  expect(openPeecMention?.sentiment).toBe("positive");
  expect(openPeecMention?.confidence).toBe(0.95);
  const candidateMention = runDetail.mentions.find(
    (mention) => mention.name === "Acme Rival"
  );
  expect(candidateMention?.detectionSource).toBe("codex");
  expect(candidateMention?.entityId).toBeUndefined();
});

test("queued prompt runs can be cancelled or deleted", async () => {
  const t = convexTest(schema, modules);
  await t.mutation(api.analytics.ensureProvidersSeeded, {});

  const promptId = await t.mutation(api.analytics.createPrompt, {
    promptText: "Queued run management prompt.",
  });

  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds: [promptId],
    label: "cancel-test",
    browserEngine: "playwright",
    providerSlugs: ["openai"],
  });
  const cancellableRuns = await t.query(api.analytics.listPromptRuns, {
    promptId,
    limit: 5,
  });
  const cancellableRun = cancellableRuns.find((run) => run.status === "queued");
  expect(cancellableRun).toBeDefined();

  await t.mutation(api.analytics.cancelPromptRun, {
    runId: cancellableRun!._id,
  });
  const cancelledRuns = await t.query(api.analytics.listPromptRuns, {
    promptId,
    limit: 5,
  });
  expect(
    cancelledRuns.find((run) => run._id === cancellableRun!._id)?.status
  ).toBe("failed");

  await t.mutation(api.analytics.triggerSelectedPromptsNow, {
    promptIds: [promptId],
    label: "delete-test",
    browserEngine: "playwright",
    providerSlugs: ["openai"],
  });
  const deletableRuns = await t.query(api.analytics.listPromptRuns, {
    promptId,
    limit: 5,
  });
  const deletableRun = deletableRuns.find((run) => run.status === "queued");
  expect(deletableRun).toBeDefined();

  await t.mutation(api.analytics.deletePromptRun, {
    runId: deletableRun!._id,
  });
  const remainingRuns = await t.query(api.analytics.listPromptRuns, {
    promptId,
    limit: 5,
  });
  expect(remainingRuns.some((run) => run._id === deletableRun!._id)).toBe(
    false
  );
  const queueStatus = await t.query(api.analytics.getQueueStatus, {});
  expect(queueStatus.queuedCount).toBe(0);
});

test("tracked entity round-trip", async () => {
  const t = convexTest(schema, modules);
  const id = await t.mutation(api.analytics.createTrackedEntity, {
    name: "Convex Test Brand",
    kind: "brand",
    ownedDomains: ["example-brand.test"],
  });
  const list = await t.query(api.analytics.listTrackedEntities, {});
  expect(
    list.some((row) => row._id === id && row.name === "Convex Test Brand")
  ).toBe(true);
});
