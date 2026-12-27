import { ConvexError, v } from "convex/values";
import { mutation, query, type QueryCtx } from "./_generated/server";
import type { Doc, Id } from "./_generated/dataModel";
import {
  enqueuePromptRunDocs,
  ensureDefaultProviders,
  insertTrackedEntity,
  normalizePromptTextForDedup,
  sanitizeSlug,
} from "./analytics";

function check(valid: unknown, message: string): asserts valid {
  if (!valid) throw new ConvexError(message);
}

// One transaction so a retry never leaves a half-created tracking setup.
export const track = mutation({
  args: {
    name: v.string(),
    domain: v.string(),
    questions: v.array(v.object({ text: v.string(), branded: v.boolean() })),
  },
  handler: async (ctx, { name, domain, questions }) => {
    const slug = sanitizeSlug(name);
    check(
      slug && questions.length > 0 && questions.length <= 50,
      "Supply a name and 1 to 50 questions."
    );
    const host = domain
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");
    check(
      /^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(host),
      "Use a hostname like example.com."
    );
    const existing = await ctx.db
      .query("trackedEntities")
      .withIndex("slug", (q) => q.eq("slug", slug))
      .unique();
    if (existing) {
      check(
        existing.active &&
          existing.name.toLowerCase() === name.trim().toLowerCase() &&
          existing.ownedDomains?.includes(host),
        "Existing entity is inactive or its name or domain differs."
      );
    }
    const entityId =
      existing?._id ??
      (await insertTrackedEntity(ctx, {
        name,
        slug,
        kind: "brand",
        ownedDomains: [host],
      }));
    const prompts = await ctx.db
      .query("prompts")
      .withIndex("entityId", (q) => q.eq("entityId", entityId))
      .collect();
    const seen = new Map<
      string,
      Pick<Doc<"prompts">, "_id" | "active" | "intentCategory">
    >(prompts.map((p) => [normalizePromptTextForDedup(p.promptText), p]));
    const ids = new Set<Id<"prompts">>();
    for (const { text, branded } of questions) {
      const normalized = normalizePromptTextForDedup(text);
      check(
        normalized && text.length <= 8000,
        "Questions must contain 1 to 8000 characters."
      );
      const prior = seen.get(normalized);
      if (prior) {
        check(
          prior.active &&
            (prior.intentCategory === "brand_factual") === branded,
          "A matching question is archived or has a different brand classification."
        );
        ids.add(prior._id);
        continue;
      }
      const now = Date.now();
      const prompt = {
        entityId,
        promptText: text.trim(),
        active: true,
        createdAt: now,
        updatedAt: now,
        intentCategory: branded
          ? ("brand_factual" as const)
          : ("category_discovery" as const),
        generatedBy: "manual" as const,
        sentimentLens: "neutral" as const,
      };
      const id = await ctx.db.insert("prompts", prompt);
      ids.add(id);
      seen.set(normalized, { ...prompt, _id: id });
    }
    if (!(await ctx.db.query("providers").first()))
      await ensureDefaultProviders(ctx);
    return { slug, entityId, promptIds: [...ids] };
  },
});

const selection = {
  entityId: v.id("trackedEntities"),
  promptIds: v.array(v.id("prompts")),
  providers: v.array(v.string()),
};

async function select(
  ctx: QueryCtx,
  args: {
    entityId: Id<"trackedEntities">;
    promptIds: Id<"prompts">[];
    providers: string[];
  }
) {
  const size = args.promptIds.length * args.providers.length;
  check(
    size > 0 && size <= 50,
    "Select 1 to 50 prompt/provider pairs. Narrow the selection with --prompt or --providers."
  );
  const found = await Promise.all(args.promptIds.map((id) => ctx.db.get(id)));
  return found.map((p) => {
    check(
      p?.active && p.entityId === args.entityId,
      "Select active prompts belonging to the entity."
    );
    return p;
  });
}

export const start = mutation({
  args: { ...selection, key: v.string() },
  handler: async (ctx, args) => {
    const { key, entityId } = args;
    check(
      /^[A-Za-z0-9_.-]{1,100}$/.test(key),
      "Use a batch key with 1 to 100 letters, digits, dots, underscores or hyphens."
    );
    const promptIds = [...new Set(args.promptIds)].sort();
    const providers = [...new Set(args.providers)].sort();
    check(
      providers.every((s) => s && s === s.trim()),
      "Use provider slugs without whitespace."
    );
    const prior = await ctx.db
      .query("agentBatches")
      .withIndex("key", (q) => q.eq("key", key))
      .unique();
    if (prior) {
      check(
        prior.entityId === entityId &&
          JSON.stringify(prior.promptIds) === JSON.stringify(promptIds) &&
          JSON.stringify(prior.providers) === JSON.stringify(providers),
        "Batch key already used for a different selection."
      );
      return { key, runIds: prior.runIds, reused: true };
    }
    const entity = await ctx.db.get(entityId);
    check(entity?.active, "Select an active entity.");
    const prompts = await select(ctx, { entityId, promptIds, providers });
    const runIds = await enqueuePromptRunDocs(ctx, prompts, key, {
      providerSlugs: providers,
    });
    await ctx.db.insert("agentBatches", {
      key,
      entityId,
      promptIds,
      providers,
      runIds,
    });
    return { key, runIds, reused: false };
  },
});

async function observation(ctx: QueryCtx, run: Doc<"promptRuns">) {
  const id = run._id;
  const base = {
    id,
    promptId: run.promptId,
    prompt: run.promptExcerpt,
    provider: run.providerSlug,
    startedAt: run.startedAt,
    status: run.status,
    intent: run.intentCategory,
  };
  if (run.status !== "success") return base;
  const [analysis, mentions, citations] = await Promise.all([
    ctx.db
      .query("runMentionAnalyses")
      .withIndex("promptRunId", (q) => q.eq("promptRunId", id))
      .order("desc")
      .first(),
    ctx.db
      .query("runEntityMentions")
      .withIndex("promptRunId", (q) => q.eq("promptRunId", id))
      .collect(),
    ctx.db
      .query("citations")
      .withIndex("promptRunId", (q) => q.eq("promptRunId", id))
      .collect(),
  ]);
  return {
    ...base,
    analysis: analysis?.status ?? "missing",
    hasAnswer: !!run.responseText?.trim(),
    mentionCount: mentions.reduce(
      (n, m) => n + (m.trackedEntityId === run.entityId ? m.mentionCount : 0),
      0
    ),
    citationCount: citations.length,
    sourceDomains: [...new Set(citations.map((c) => c.domain))],
    ownedCitationCount: citations.filter(
      (c) => c.isOwned && c.trackedEntityId === run.entityId
    ).length,
  };
}

export const results = query({
  args: { key: v.string() },
  handler: async (ctx, { key }) => {
    const batch = await ctx.db
      .query("agentBatches")
      .withIndex("key", (q) => q.eq("key", key))
      .unique();
    check(batch, "Unknown batch key. Check the key and backend.");
    return Promise.all(
      batch.runIds.map(async (id) => {
        const run = await ctx.db.get(id);
        return run ? observation(ctx, run) : { id, status: "deleted" as const };
      })
    );
  },
});

export const latest = query({
  args: selection,
  handler: async (ctx, args) => {
    const prompts = await select(ctx, args);
    return Promise.all(
      prompts.flatMap((p) =>
        args.providers.map(async (provider) => {
          const run = await ctx.db
            .query("promptRuns")
            .withIndex("prompt_provider_startedAt", (q) =>
              q.eq("promptId", p._id).eq("providerSlug", provider)
            )
            .order("desc")
            .first();
          return run && run.entityId === args.entityId
            ? observation(ctx, run)
            : {
                promptId: p._id,
                provider,
                prompt: p.promptText,
                status: "missing" as const,
              };
        })
      )
    );
  },
});
