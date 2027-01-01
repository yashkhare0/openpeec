import { createHash } from "node:crypto";
import { catalog, home, product, label } from "./storage.mjs";
import { buildProfile, domainOf } from "./profile.mjs";
import { enrich, rankActions, compareAudits } from "./insights.mjs";
import { scoreAudit } from "./score.mjs";
import { brief } from "./brief.mjs";
import { manualSnapshot, pastePack } from "./manual.mjs";

function record(store, state, id, snapshot, source, profile, meta = {}) {
  label(id);
  if (
    snapshot.version !== 1 ||
    !Array.isArray(snapshot.rows) ||
    !Array.isArray(snapshot.answers)
  )
    throw new Error("Incompatible snapshot.");
  const existing = state.history.find((x) => x.label === id);
  if (existing && (existing.source !== source || source !== "collection"))
    throw new Error("This label is already in use.");
  const measuredAt =
    Math.max(...snapshot.rows.map((r) => Number(r.startedAt) || 0), 0) ||
    Date.parse(snapshot.savedAt);
  const run = {
    label: id,
    source,
    savedAt: snapshot.savedAt,
    profile,
    reviews: existing ? store.snapshot(id).reviews : {},
    ...meta,
  };
  const data = { ...run, snapshot };
  // Validate before making the measurement visible in history.
  const score = scoreAudit(snapshot, profile, run.reviews);
  store.writeSnapshot(id, data);
  state.history = state.history.filter((x) => x.label !== id);
  state.history.unshift({
    label: id,
    measuredAt,
    savedAt: run.savedAt,
    source,
    answers: score.summary.answers,
    total: score.summary.total,
  });
  state.history.sort((a, b) => b.measuredAt - a.measuredAt);
}

function loadAudit(store, state, at) {
  const id = at || state.history[0]?.label;
  if (!id) return null;
  if (!state.history.some((x) => x.label === id))
    throw new Error("Unknown measurement.");
  return store.snapshot(id);
}

function report(run, site) {
  if (!run)
    return {
      rows: [],
      competitors: [],
      summary: null,
      actions: rankActions([], site),
    };
  const { label, savedAt, profile, snapshot, reviews, collection } = run;
  const score = scoreAudit(snapshot, profile, reviews);
  const rows = enrich(score, snapshot);
  const actions = rankActions(rows, site);
  return {
    ...score,
    rows,
    label,
    savedAt,
    brand: profile.brand,
    market: profile.market,
    actions,
    collection,
  };
}

function comparison(store, state, run, current, since) {
  if (!run) throw new Error("Save a measurement before comparing.");
  const index = state.history.findIndex((h) => h.label === run.label);
  const prior = state.history.slice(index + 1);
  const baseline = since
    ? (prior.find((h) => h.label === since) ??
      prior.filter((h) => h.measuredAt >= Date.parse(since)).at(-1))
    : prior[0];
  if (!baseline)
    throw new Error("Choose an earlier saved measurement for comparison.");
  const change = state.experiments.find((e) => e.baseline === baseline.label);
  return {
    ...compareAudits(
      report(loadAudit(store, state, baseline.label)),
      current,
      change?.control
    ),
    experiment: change,
  };
}

function overview(store, state, at) {
  const run = loadAudit(store, state, at);
  const current = report(run, state.site);
  const prior =
    run &&
    state.history.findIndex((h) => h.label === run.label) + 1 <
      state.history.length;
  return {
    ...state,
    ...current,
    comparison: prior ? comparison(store, state, run, current) : null,
  };
}

function projectRequired(state) {
  if (!state.profile)
    throw new Error("Create the product with audit DOMAIN first.");
}

function updatePlan(store, state, domain, options) {
  const input = { ...options.profile };
  if (
    input.includeBranded &&
    state.profile?.questions?.length &&
    !options.regenerate
  )
    throw new Error(
      "Use --regenerate to replace a saved plan with optional branded checks."
    );
  if (options.from) {
    const run = loadAudit(store, state, options.from);
    if (!run) throw new Error("Choose a saved measurement.");
    const rows = report(run).rows.filter((r) => r.exact);
    input.questions = [
      ...new Map(
        rows.map((r) => [
          r.question,
          {
            text: r.question,
            branded: r.branded,
            words: r.words,
            intent: r.intent,
          },
        ])
      ).values(),
    ];
    if (!input.questions.length)
      throw new Error("No complete questions in this measurement.");
  }
  if (input.domain && domainOf(input.domain) !== domain)
    throw new Error("Profile domain does not match the project.");
  state.profile = buildProfile(
    domain,
    input,
    options.regenerate ? { ...state.profile, questions: [] } : state.profile,
    state.site?.pages?.[0]
  );
}

function review(store, state, o) {
  const run = loadAudit(store, state, o.at);
  if (!run || !run.snapshot.answers.some((a) => a.id === o.id))
    throw new Error("Select a captured run ID.");
  if (o.clear) delete run.reviews[o.id];
  else {
    if (
      !Array.isArray(o.recommended) ||
      o.recommended.some((n) => typeof n !== "string" || !n.trim())
    )
      throw new Error("Supply recommended names in order or an empty list.");
    run.reviews[o.id] = {
      recommended: o.recommended,
      verdict: o.verdict,
      notes: o.notes,
    };
  }
  report(run);
  store.writeSnapshot(run.label, run);
}

function experiment(store, state, o) {
  const run = loadAudit(store, state, o.at);
  if (!run || !o.change?.trim())
    throw new Error("Select a measurement and describe the change.");
  const control = o.control ?? [];
  if (
    !Array.isArray(control) ||
    control.some((id) => !run.snapshot.rows.some((r) => r.promptId === id))
  )
    throw new Error("Use prompt IDs from the baseline as controls.");
  if (o.url && domainOf(o.url) !== state.profile.domain)
    throw new Error("Use a URL on the tracked domain.");
  const event = {
    baseline: run.label,
    change: o.change.trim(),
    control,
    url: o.url,
    recordedAt: new Date().toISOString(),
  };
  state.experiments.unshift(event);
  return event;
}

async function measure(store, state, o, profile = state.profile) {
  const { collect } = await import("./collect.mjs");
  if (o.key) label(o.key);
  if (o.retryOf) label(o.retryOf);
  const original = state.history.find((h) => h.label === o.key);
  const previous = original ? store.snapshot(o.key) : null;
  if (
    previous &&
    (previous.source !== "collection" ||
      (JSON.stringify(previous.profile) !== JSON.stringify(profile) &&
        !o.resume))
  )
    throw new Error("Selection changed. Use a new measurement key.");
  const selected = o.resume && previous ? previous.profile : profile;
  const providers = o.providers ?? previous?.providers;
  const retryOf = o.retryOf ?? previous?.collection?.retryOf;
  const baseline =
    retryOf && state.history.some((h) => h.label === retryOf)
      ? store.snapshot(retryOf)
      : undefined;
  // Providers can recover separately. Replay prior selections in order so
  // a later repair keeps answers from earlier repairs and refreshes pending jobs.
  const repairs = [];
  const visited = new Set([o.key]);
  let root = baseline;
  while (root?.collection?.retryOf) {
    const { retrySelection, retryOf: parent } = root.collection;
    if (visited.has(root.label) || !retrySelection?.length)
      throw new Error("Cannot reconstruct the prior retry selection.");
    visited.add(root.label);
    repairs.unshift({ key: root.label, selection: retrySelection });
    root = store.snapshot(parent);
  }
  if (
    previous &&
    (JSON.stringify([...providers].sort()) !==
      JSON.stringify([...previous.providers].sort()) ||
      retryOf !== previous.collection.retryOf)
  )
    throw new Error(
      "Cannot change providers or retry selection with an existing key."
    );
  const { snapshot, ...result } = await collect(selected, {
    ...o,
    providers,
    retryOf,
    originalProviders: root?.providers,
    originalKey: root?.label,
    repairs,
    retrySelection: previous?.collection?.retrySelection,
  });
  if (snapshot && snapshot.rows.length) {
    if (
      previous &&
      previous.snapshot.rows.some(
        (row) => row.id && !snapshot.rows.some((r) => r.id === row.id)
      )
    )
      throw new Error(
        "Incomplete refresh. The existing measurement is preserved."
      );
    if (
      previous &&
      previous.snapshot.answers.some(
        (a) => !snapshot.answers.some((r) => r.id === a.id)
      )
    )
      throw new Error(
        "Some answers could not be refreshed. The existing measurement is preserved."
      );
    record(store, state, o.key, snapshot, "collection", selected, {
      providers,
      ...(baseline && !previous
        ? {
            reviews: Object.fromEntries(
              Object.entries(baseline.reviews).filter(([id]) =>
                snapshot.answers.some((a) => a.id === id)
              )
            ),
          }
        : {}),
      collection: {
        status: result.status,
        hints: result.hints,
        issues: result.issues,
        retryOf,
        retrySelection: retryOf
          ? result.batches.map((b) => ({
              provider: b.providers[0],
              promptIds: b.promptIds,
            }))
          : undefined,
      },
    });
    store.save(state);
    return {
      ...result,
      summary: report(store.snapshot(o.key)).summary,
      label: o.key,
    };
  }
  return result;
}

const week = 7 * 24 * 3600 * 1000;
async function monitor(store, state, o) {
  if (o.stop) {
    delete state.schedule;
    store.save(state);
    return { active: false };
  }
  if (!o.weekly) throw new Error("Choose --weekly or --stop.");
  const preview = await measure(store, state, {
    providers: o.providers,
    dryRun: true,
    selection: o.selection,
  });
  if (!o.confirm || !preview.ready) return { ...preview, active: false };
  state.schedule = {
    profile: state.profile,
    providers: o.providers,
    next: new Date(Date.now() + week).toISOString(),
  };
  store.save(state);
  return {
    active: true,
    next: state.schedule.next,
    pairs: preview.pairs,
    providers: o.providers,
    worker: "pnpm dev:agent",
  };
}

async function tick(store, state) {
  const job = state.schedule;
  if (!job || Date.parse(job.next) > Date.now()) return null;
  const key =
    "weekly-" +
    createHash("sha256")
      .update(JSON.stringify([job.profile, job.providers, job.next]))
      .digest("hex")
      .slice(0, 20);
  const result = await measure(
    store,
    state,
    { key, providers: job.providers, resume: !!job.submitted, wait: 0 },
    job.profile
  );
  job.status = result.status;
  job.issues = result.issues;
  if (result.label && !result.issues.length) job.submitted = true;
  if (
    ["partial", "complete"].includes(job.status) &&
    result.label &&
    !result.issues.length
  ) {
    job.last = key;
    job.next = new Date(Date.now() + week).toISOString();
    delete job.submitted;
  }
  store.save(state);
  return { key, status: result.status, issues: result.issues, next: job.next };
}

export async function execute(command, options = {}, base = home) {
  if (command === "campaigns") return catalog(base);
  const o = options;
  const domain = domainOf(o.domain);
  const store = product(base, domain);
  if (command === "landscape") {
    const state = store.load();
    if (!o.profile?.task?.trim() && !state.profile?.task)
      throw new Error(
        "Use --task with a buyer goal, such as record a demo. See openpeec --guide."
      );
    updatePlan(store, state, domain, { profile: o.profile, regenerate: true });
    return state.profile;
  }
  const reads = [
    "brief",
    "paste-pack",
    "workspace",
    "competitors",
    "opportunities",
    "fixes",
    "compare",
    "evidence",
  ];
  if (reads.includes(command) || (command === "measure" && o.dryRun === true)) {
    const state = store.load();
    projectRequired(state);
    if (command === "measure") return measure(store, state, o);
    if (command === "brief")
      return { text: brief(overview(store, state, o.at)) };
    if (command === "paste-pack") return pastePack(state.profile, o.provider);
    if (command === "workspace") return overview(store, state, o.at);
    const run = loadAudit(store, state, o.at);
    if (command === "evidence") {
      const answer = run?.snapshot.answers.find((a) => a.id === o.id);
      if (!answer) throw new Error("No saved answer for this run.");
      return answer;
    }
    const current = report(run, state.site);
    if (command === "compare")
      return comparison(store, state, run, current, o.since);
    if (command === "competitors")
      return {
        label: run?.label,
        competitors: current.competitors,
        discovery: current.summary?.discovery,
      };
    const actions = o.rank
      ? current.actions.filter((a) => a.rank === o.rank)
      : current.actions;
    if (o.rank && !actions.length) throw new Error("No action with that rank.");
    if (command === "fixes" && o.draft) {
      const { draftFix, writeDraft } = await import("./writer.mjs");
      const drafts = actions.map((a) => ({
        rank: a.rank,
        title: a.title,
        markdown: draftFix(a, run?.profile || state.profile),
      }));
      if (o.write) return writeDraft(actions, run?.profile || state.profile);
      return { label: run?.label, drafts };
    }
    return { label: run?.label, actions };
  }
  return store.write(async () => {
    const state = store.load();
    if (command === "tick") return tick(store, state);
    if (["plan", "audit", "scan"].includes(command)) {
      if (
        command === "scan" ||
        o.scan ||
        (!state.profile && !o.snapshot && command === "audit" && !o.offline)
      ) {
        const { scanSite } = await import("./site.mjs");
        state.site = await scanSite(domain);
      }
      updatePlan(store, state, domain, o);
      if (command === "audit" && o.snapshot) {
        const id = label(o.snapshot);
        if (
          !state.history.some((h) => h.label === id && h.source === "offline")
        ) {
          const data = store.importSnapshot(id);
          record(store, state, id, data, "offline", state.profile);
        }
      }
      store.save(state);
      if (command === "scan") return state.site;
      if (command === "plan") return state.profile;
      return overview(store, state, o.at ?? o.snapshot);
    }
    projectRequired(state);
    if (command === "import-answers") {
      const id = label(o.key);
      record(
        store,
        state,
        id,
        manualSnapshot(state.profile, o.file),
        "manual",
        state.profile
      );
      store.save(state);
      return overview(store, state, id);
    }
    if (command === "review") {
      review(store, state, o);
      return report(loadAudit(store, state, o.at), state.site);
    }
    if (command === "measure") return measure(store, state, o);
    if (command === "monitor") return monitor(store, state, o);
    if (command === "experiment") {
      const event = experiment(store, state, o);
      store.save(state);
      return event;
    }
    throw new Error("Unknown growth command.");
  });
}
