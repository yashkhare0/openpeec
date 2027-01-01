const normalized = (text) =>
  String(text ?? "")
    .trim()
    .replace(/\s+/g, " ")
    .toLowerCase();
const count = (rows, fn) => rows.filter(fn).length;
const round = (value) => Math.round(value * 1000) / 1000;

export function enrich(score, snapshot) {
  const answers = new Map(snapshot.answers.map((a) => [a.id, a]));
  return score.rows.map((row) => {
    const answer = answers.get(row.id);
    const question = row.prompt;
    const exact = Boolean(
      question && !row.unclassified && !/(…|\.\.\.)$/.test(question)
    );
    return {
      ...row,
      question: question || "Question unavailable",
      exact,
      links: (answer?.citations || []).map(
        ({ domain, url, title, isOwned }) => ({ domain, url, title, isOwned })
      ),
    };
  });
}

function loss(row) {
  if (row.unclassified) return "review";
  if (row.verdict === "mistaken") return "identity";
  if (row.verdict === "rejected") return "objection";
  if (row.branded)
    return row.verdict === "absent" ||
      row.verdict === "unknown" ||
      !row.reviewed
      ? "accuracy"
      : null;
  if (row.verdict === "recommended") return !row.cited ? "source" : null;
  if (row.cited) return "cited";
  if (row.recommended.length) return "displaced";
  if (row.mentioned) return "mention";
  return row.uncertain ? "review" : "open";
}

const reasons = {
  identity: [
    "Correct mistaken identity",
    "Publish an unambiguous product definition, official URL and verified getting-started steps. Check the conflicting source before requesting a correction.",
    10,
  ],
  accuracy: [
    "Verify a branded answer",
    "Check the response against current product documentation. Record the exact incorrect claim and its source before editing.",
    5,
  ],
  objection: [
    "Address an objection",
    "Reproduce the limitation, document when it applies and publish a tested workaround if one exists.",
    8,
  ],
  cited: [
    "Turn a citation into a recommendation",
    "Add a worked buyer example, a verifiable outcome and a clear next step to the cited page.",
    7,
  ],
  source: [
    "Earn a first-party citation",
    "Create a stable page that demonstrates the recommended workflow with reproducible steps and the current limits.",
    4,
  ],
  displaced: [
    "Compete for a recommendation",
    "Show the same task from start to finish under identical conditions. Compare cost, output and limitations using primary evidence.",
    7,
  ],
  mention: [
    "Explain who should choose this product",
    "Give the buyer a decision rule with a concrete example and a case where another tool fits better.",
    6,
  ],
  open: [
    "Answer an unmet buyer question",
    "Publish a direct answer, proof of the result, and a short path to try it.",
    4,
  ],
  review: [
    "Check the recommendation order",
    "Read the answer and record its actual picks. Verify which sources support them.",
    2,
  ],
};

export function rankActions(rows, site) {
  const groups = new Map();
  for (const row of rows.filter((r) => r.captured)) {
    const kind = loss(row);
    if (!kind) continue;
    const key = kind + "|" + normalized(row.question);
    const [title, fix, base] = reasons[kind];
    const item = groups.get(key) ?? {
      kind,
      title,
      fix,
      question: row.question,
      weight: 0,
      runIds: [],
      providers: [],
      rivals: [],
      sources: [],
      quotes: [],
    };
    const transactional =
      /compar|alternative|price|pricing|recommendation/.test(row.intent || "");
    item.weight += base + (transactional ? 3 : 0);
    item.runIds.push(row.id);
    item.providers.push(row.provider);
    item.rivals.push(...row.recommended);
    item.sources.push(...row.links.map((l) => l.url).filter(Boolean));
    if (row.evidence) item.quotes.push(row.evidence);
    groups.set(key, item);
  }
  const actions = [...groups.values()].map((item) => {
    const rivals = [...new Set(item.rivals)];
    const providers = [...new Set(item.providers)];
    if (item.kind === "displaced") {
      const strongest = [...rivals].sort(
        (a, b) =>
          count(item.rivals, (x) => x === b) -
          count(item.rivals, (x) => x === a)
      )[0];
      item.title = "Show how you compare with " + strongest;
      const votes = count(item.rivals, (x) => x === strongest);
      item.fix =
        strongest +
        " was picked in " +
        votes +
        " of " +
        item.runIds.length +
        " answers to this question. " +
        item.fix;
    }
    return { ...item, rivals, providers, sources: [...new Set(item.sources)] };
  });
  for (const finding of site?.findings ?? []) {
    actions.push({
      kind: "site",
      title: finding.title,
      question: finding.detail,
      fix: finding.fix,
      weight: { high: 15, medium: 7, low: 3 }[finding.priority] || 3,
      sources: [finding.url].filter(Boolean),
      runIds: [],
      providers: [],
      rivals: [],
      quotes: [],
    });
  }
  return actions
    .sort((a, b) => b.weight - a.weight)
    .map((a, i) => ({ ...a, rank: i + 1 }));
}

export function compareAudits(before, after, controls = []) {
  const sameMarket =
    before.market === after.market && before.brand === after.brand;
  const key = (r) =>
    JSON.stringify([r.provider, normalized(r.question), r.branded]);
  const eligible = (r) => r.captured && r.exact && r.branded === false;
  const baseline = new Map(
    before.rows.filter(eligible).map((r) => [key(r), r])
  );
  const pairs = [];
  for (const current of after.rows.filter(eligible)) {
    const prior = baseline.get(key(current));
    if (
      !prior ||
      prior.id === current.id ||
      prior.startedAt >= current.startedAt ||
      !sameMarket
    )
      continue;
    baseline.delete(key(current));
    pairs.push({ prior, current, control: controls.includes(prior.promptId) });
  }
  function metrics(group) {
    const out = { pairs: group.length };
    for (const name of [
      "recommended",
      "cited",
      "mentioned",
      "firstChoice",
      "reviewed",
    ]) {
      const yes = (r) =>
        name === "recommended"
          ? r.verdict === "recommended"
          : name === "firstChoice"
            ? r.position === 1
            : r[name] === true;
      const from = count(group, (p) => yes(p.prior)),
        to = count(group, (p) => yes(p.current));
      out[name] = {
        from,
        to,
        change: to - from,
        points: group.length ? round((100 * (to - from)) / group.length) : null,
      };
    }
    return out;
  }
  return {
    before: before.label,
    after: after.label,
    ...metrics(pairs),
    reviewedPairs: metrics(
      pairs.filter((p) => p.prior.reviewed && p.current.reviewed)
    ),
    provisional: pairs.some((p) => !p.prior.reviewed || !p.current.reviewed),
    control: metrics(pairs.filter((p) => p.control)),
    treatment: metrics(pairs.filter((p) => !p.control)),
    matches: pairs.map(({ prior, current, control }) => ({
      question: current.question,
      provider: current.provider,
      control,
      before: prior.id,
      after: current.id,
      from: prior.verdict,
      to: current.verdict,
    })),
    limitation: !sameMarket
      ? "Brand or market changed."
      : !pairs.length
        ? "No new, matched discovery answers."
        : "Only new runs with the same provider and exact question are paired. Check locale, session and search mode before inferring an effect.",
  };
}
