import { cli, connect, summarize } from "../openpeec.mjs";
import { createHash } from "node:crypto";
import { isRunnableProvider } from "../../runner/providers/index.mjs";

const normalize = (text) => text.trim().replace(/\s+/g, " ").toLowerCase();
const pair = (row) => row.provider + "/" + row.promptId;
const keyPattern = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}$/;

function commandClient() {
  let connection;
  return async (...args) => {
    const { body } = await cli(args, () => (connection ??= connect()));
    // Both timed-out and incomplete batches carry usable evidence.
    if (!body.data) throw new Error(body.error.message);
    return body.data;
  };
}

function validate(
  { brand, domain, questions },
  { providers, key, retryOf, wait, resume }
) {
  if (!brand?.trim() || !domain?.trim())
    throw new Error("Specify a brand and domain.");
  if (!Array.isArray(questions) || !questions.length || questions.length > 50)
    throw new Error("Supply 1 to 50 questions.");
  const seen = new Set();
  for (const { text } of questions) {
    if (!text?.trim() || text.length > 8000 || seen.has(normalize(text)))
      throw new Error(
        "Use unique, nonempty questions of up to 8000 characters."
      );
    seen.add(normalize(text));
  }
  if (
    !Array.isArray(providers) ||
    !providers.length ||
    providers.some((p) => !p?.trim())
  )
    throw new Error("Specify providers to preview or collect answers.");
  if (wait != null && (!Number.isInteger(wait) || wait < 0 || wait > 3600))
    throw new Error("Wait must be an integer from 0 to 3600 seconds.");
  if (resume && !key) throw new Error("Resume requires the original key.");
  if (retryOf != null && (key === retryOf || !keyPattern.test(retryOf)))
    throw new Error(
      "Retry requires a valid original key and a different new key."
    );
  if (key != null && !keyPattern.test(key))
    throw new Error(
      "Use 1 to 100 letters, digits, dots, underscores or hyphens for the key."
    );
}

function providerInfo(slug, status) {
  const saved = status?.providers.find((p) => p.slug === slug);
  const runnable = isRunnableProvider(slug);
  // An empty deployment seeds its default providers on the first track mutation.
  const bootstrap = status?.providers.length === 0 && runnable;
  const active = saved?.active ?? bootstrap;
  return { ...saved, slug, configured: !!saved, active, runnable, bootstrap };
}

async function preview(profile, providers, request, issues) {
  let status;
  let entity;
  let stored = [];
  try {
    status = await request("status");
    const entities = await request("entities");
    const host = profile.domain
      .trim()
      .toLowerCase()
      .replace(/^www\./, "");
    entity = entities.find((e) => e.ownedDomains?.includes(host));
    if (
      !entity &&
      entities.some((e) => normalize(e.name) === normalize(profile.brand))
    )
      issues.push("This brand already belongs to a different domain.");
    if (
      entity &&
      (!entity.active || normalize(entity.name) !== normalize(profile.brand))
    )
      issues.push(
        "The domain belongs to a different or inactive tracked entity."
      );
    if (entity) stored = await request("prompts", entity.id);
  } catch (error) {
    issues.push(error.message);
  }
  const questions = profile.questions.map((q) => {
    const prompt = stored.find((p) => normalize(p.text) === normalize(q.text));
    if (prompt && (prompt.intent === "brand_factual") !== !!q.branded)
      issues.push("A saved question has a different branded classification.");
    return { ...q, text: prompt?.text ?? q.text.trim(), promptId: prompt?.id };
  });
  return {
    entity: entity?.slug,
    entityId: entity?.id,
    providers: providers.map((slug) => providerInfo(slug, status)),
    analysisReachable: status?.analysisReachable ?? null,
    questions,
  };
}

function batchesFor(groups, key) {
  const batches = [];
  for (const { questions, providers } of groups) {
    const step = Math.floor(50 / providers.length);
    if (!step) throw new Error("Select up to 50 providers.");
    for (let i = 0; i < questions.length; i += step) {
      const suffix = batches.length ? "." + (batches.length + 1) : "";
      const selected = questions.slice(i, i + step);
      if (key && key.length + suffix.length > 100)
        throw new Error("Shorten the key to leave room for batch suffixes.");
      batches.push({
        key: key ? key + suffix : undefined,
        providers,
        questions: selected.map((q) => q.text),
        promptIds: selected.map((q) => q.promptId ?? null),
        pairs: selected.length * providers.length,
      });
    }
  }
  return batches;
}

async function track(profile, plan, request) {
  if (plan.entityId && plan.questions.every((q) => q.promptId)) return;
  // Only the IDs returned by track are used. Never submit the entire campaign.
  const sorted = [...plan.questions].sort(
    (a, b) => Number(!!a.branded) - Number(!!b.branded)
  );
  const saved = await request(
    "track",
    profile.brand,
    "--domain",
    profile.domain,
    ...sorted.map(
      (q) => (q.branded ? "--brand-question=" : "--question=") + q.text
    )
  );
  if (
    saved.promptIds.length !== sorted.length ||
    (plan.entityId && plan.entityId !== saved.entityId)
  )
    throw new Error("Tracking selection changed. Preview the questions again.");
  plan.entity = saved.slug;
  plan.entityId = saved.entityId;
  sorted.forEach((q, i) => {
    q.promptId = saved.promptIds[i];
  });
}

function checkSelection(batch, rows) {
  const expected = new Set(
    batch.providers.flatMap((provider) =>
      batch.promptIds.map((id) => provider + "/" + id)
    )
  );
  if (
    rows.length !== expected.size ||
    rows.some((r) => r.status !== "deleted" && !expected.delete(pair(r)))
  )
    throw new Error(
      "Batch does not match the selected questions and providers."
    );
}

function selectedGroups(questions, selection) {
  return selection.map(({ provider, promptIds }) => ({
    providers: [provider],
    questions: questions.filter((q) => promptIds.includes(q.promptId)),
  }));
}

async function priorResults(
  request,
  plan,
  providers,
  originalKey,
  repairs = []
) {
  if (plan.questions.some((q) => !q.promptId))
    throw new Error("Retries require the original saved questions.");
  const rows = new Map();
  const batches = batchesFor(
    [{ questions: plan.questions, providers }],
    originalKey
  );
  for (const { key, selection } of repairs)
    batches.push(...batchesFor(selectedGroups(plan.questions, selection), key));
  for (const batch of batches) {
    const result = await request("results", batch.key);
    checkSelection(batch, result.rows);
    // Deleted rows may lack prompt IDs. Keep those gaps distinct.
    for (const row of result.rows)
      rows.set(row.promptId ? pair(row) : row, row);
  }
  return [...rows.values()];
}

function retryGroups(questions, providers, previous) {
  // Keep the original answer for analysis-only failures. A retry never fans out
  // across a rectangle that includes already answered or still-running pairs.
  const retryable = new Set(
    previous
      .filter(
        (r) =>
          ["failed", "blocked"].includes(r.status) ||
          (r.status === "success" && !r.hasAnswer)
      )
      .map(pair)
  );
  return providers
    .map((provider) => ({
      providers: [provider],
      questions: questions.filter((q) =>
        retryable.has(pair({ provider, promptId: q.promptId }))
      ),
    }))
    .filter((group) => group.questions.length);
}

async function submit(request, plan, issues) {
  for (const batch of plan.batches) {
    try {
      const saved = await request(
        "run",
        plan.entityId,
        "--providers",
        batch.providers.join(","),
        ...batch.promptIds.flatMap((id) => ["--prompt", id]),
        "--key",
        batch.key
      );
      batch.reused = saved.reused;
    } catch (error) {
      issues.push(batch.key + ": " + error.message);
      // The write may have succeeded. Read back the keys before attempting more.
      break;
    }
  }
}

async function readBatches(request, batches, wait, issues) {
  const groups = await Promise.all(
    batches.map(async (batch) => {
      try {
        const { rows } = await request(
          "results",
          batch.key,
          ...(wait ? ["--wait", String(wait)] : [])
        );
        checkSelection(batch, rows);
        return rows;
      } catch (error) {
        issues.push(batch.key + ": " + error.message);
        return batch.providers.flatMap((provider) =>
          batch.promptIds.map((promptId, i) => ({
            provider,
            promptId,
            prompt: batch.questions[i],
            status: "unavailable",
            hint: "Check results for the same key before submitting again.",
          }))
        );
      }
    })
  );
  return groups.flat();
}

function annotateQuestions(plan, rows) {
  const questions = new Map(plan.questions.map((q) => [q.promptId, q]));
  for (const row of rows) {
    // The basic track mutation assigns every non-branded prompt the same intent.
    // Keep the buyer's actual intent and wording for this measurement.
    const q = questions.get(row.promptId);
    if (q?.intent) row.intent = q.intent;
    if (q?.words) row.words = q.words;
    if (q && !row.prompt) row.prompt = q.text;
  }
}

async function snapshot(request, plan, rows) {
  annotateQuestions(plan, rows);
  const answers = [];
  for (const row of rows.filter((r) => r.hasAnswer)) {
    try {
      const detail = await request("answer", row.id);
      if (row.id !== detail.id || !detail.answer?.trim())
        throw new Error("Saved answer is unavailable.");
      answers.push(detail);
    } catch (error) {
      plan.issues.push(row.id + ": " + error.message);
      row.hint =
        "Read this answer again with the same key. Do not rerun this prompt.";
      row.evidenceMissing = true;
    }
  }
  return {
    version: 1,
    key: plan.key,
    entity: plan.entity,
    savedAt: new Date().toISOString(),
    rows,
    summary: summarize(rows),
    answers,
  };
}

function hints(plan) {
  const notes = new Set();
  if (plan.analysisReachable === false)
    notes.add(
      "The analysis bridge is offline. Start the bridge and mention worker to process saved answers."
    );
  for (const p of plan.providers) {
    if (p.latestStatus === "blocked")
      notes.add(
        `${p.name || p.slug} blocked its last request. Check access before collecting.`
      );
  }
  for (const row of plan.snapshot?.rows ?? []) {
    if (row.hint) notes.add(row.hint);
    if (row.retryAnalysis)
      notes.add(
        "Use retry-analysis RUN_ID for missing or failed analysis on a saved answer."
      );
  }
  if (plan.snapshot?.summary.pending)
    notes.add(
      "Resume with the same key. Check that the headless workers are running if jobs stay queued."
    );
  return [...notes];
}

async function prepare(profile, options, request) {
  const { key, retryOf, resume, dryRun = !key } = options;
  if (!dryRun && !key) throw new Error("A stable key is required to submit.");
  const providers = [...new Set(options.providers.map((s) => s.trim()))].sort();
  const originalProviders = options.originalProviders ?? providers;
  if (retryOf && providers.some((p) => !originalProviders.includes(p)))
    throw new Error("Choose providers from the original measurement.");
  const issues = [];
  const plan = {
    ...(await preview(profile, providers, request, issues)),
    key,
    retryOf,
    dryRun,
    issues,
    snapshot: null,
  };
  let previous = [];
  if (retryOf && !issues.length) {
    try {
      previous = await priorResults(
        request,
        plan,
        originalProviders,
        options.originalKey ?? retryOf,
        options.repairs
      );
    } catch (error) {
      issues.push(error.message);
    }
  }
  const groups =
    retryOf && options.retrySelection
      ? selectedGroups(plan.questions, options.retrySelection)
      : retryOf
        ? retryGroups(plan.questions, providers, previous)
        : [{ questions: plan.questions, providers }];
  plan.batches = batchesFor(groups, key);
  plan.pairs = plan.batches.reduce((n, b) => n + b.pairs, 0);
  checkReadiness(plan, resume);
  plan.ready = issues.length === 0;
  plan.status = !plan.ready ? "unavailable" : plan.pairs ? "preview" : "empty";
  return { plan, groups, previous };
}

function checkReadiness(plan, resume) {
  if (resume) {
    if (plan.questions.some((q) => !q.promptId))
      plan.issues.push("Resume requires the original questions.");
    return;
  }
  const selected = new Set(plan.batches.flatMap((b) => b.providers));
  for (const p of plan.providers) {
    if (!selected.has(p.slug)) continue;
    if (!p.runnable) plan.issues.push("No browser adapter for " + p.slug + ".");
    else if (!p.active)
      plan.issues.push("Provider unavailable or disabled: " + p.slug + ".");
  }
}

export async function collect(profile, options, request = commandClient()) {
  validate(profile, options);
  const { plan, groups, previous } = await prepare(profile, options, request);
  plan.selection = createHash("sha256")
    .update(
      JSON.stringify([
        profile.brand,
        profile.domain,
        plan.batches.map(({ questions, providers }) => [questions, providers]),
      ])
    )
    .digest("hex");
  if (options.selection && options.selection !== plan.selection)
    throw new Error(
      "The requested questions or providers changed. Preview the run again."
    );
  if (!plan.ready || plan.dryRun || !plan.pairs)
    return { ...plan, hints: hints(plan) };
  if (!options.resume) {
    await track(profile, plan, request);
    plan.batches = batchesFor(groups, plan.key);
    await submit(request, plan, plan.issues);
  }
  const fresh = await readBatches(
    request,
    plan.batches,
    options.wait,
    plan.issues
  );
  if (fresh.every((r) => r.status === "unavailable"))
    return {
      ...plan,
      ready: false,
      status: "unavailable",
      hints: [...hints(plan), fresh[0].hint],
    };
  const replaced = new Set(fresh.map(pair));
  const rows = [
    ...previous.filter((row) => !replaced.has(pair(row))),
    ...fresh,
  ];
  plan.snapshot = await snapshot(request, plan, rows);
  const { pending, problems } = plan.snapshot.summary;
  plan.status = pending
    ? "pending"
    : problems || plan.issues.length
      ? "partial"
      : "complete";
  return { ...plan, hints: hints(plan) };
}
