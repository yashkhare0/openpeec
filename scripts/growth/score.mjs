// Only evidence in the prose can imply an endorsement. Neither citation order
// nor sentiment is an ordered recommendation list.
const clean = (value) =>
  String(value ?? "")
    .replace(/\s+/gu, " ")
    .trim();
const key = (value) => clean(value).toLowerCase();
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
const boundary = "[\\p{L}\\p{N}_]";
const pattern = (names) =>
  new RegExp(
    "(?<!" +
      boundary +
      ")(?:" +
      names
        .sort((a, b) => b.length - a.length)
        .map(escape)
        .join("|") +
      ")(?!" +
      boundary +
      ")",
    "giu"
  );
const waiting = (state) => ["queued", "running"].includes(state);

function trackedNames(profile) {
  const names = new Map();
  for (const product of [
    { name: profile.brand, aliases: profile.aliases },
    ...(profile.competitors ?? []),
  ]) {
    const name = clean(product.name);
    if (!name) throw new Error("Every tracked product needs a name.");
    for (const term of [name, ...(product.aliases ?? [])]) {
      const token = key(term);
      if (!token) continue;
      if (names.has(token) && names.get(token) !== name)
        throw new Error("Give each tracked product distinct aliases.");
      names.set(token, name);
    }
  }
  return names;
}

function promptInfo(row, answer, profile) {
  const excerpt = clean(row.prompt || answer?.promptExcerpt);
  const current = clean(answer?.currentPrompt);
  const short = /(?:…|\.\.\.)$/.test(excerpt);
  const matches =
    !excerpt ||
    (short
      ? current.startsWith(excerpt.replace(/…$|\.\.\.$/, ""))
      : current === excerpt);
  const prompt = current && matches ? current : excerpt;
  const meta = profile.questions?.find((q) => key(q.text) === key(prompt));
  const intent = meta?.intent ?? row.intent;
  const branded = !!(
    meta?.branded ||
    row.intent === "brand_factual" ||
    ["brand_factual", "branded"].includes(intent) ||
    pattern(
      [profile.brand, ...(profile.aliases ?? [])].map(key).filter(Boolean)
    ).test(prompt) ||
    (profile.domain && key(prompt).includes(key(profile.domain)))
  );
  return {
    prompt,
    intent,
    branded,
    words: branded ? "branded" : meta?.words || row.words || "untagged",
    unclassified: !branded && (!prompt || (short && !matches)),
  };
}

function citedLinks(answer, domain) {
  const urls = [],
    ownedUrls = [];
  const root = key(domain).replace(/^www\./, "");
  for (const { url } of answer?.citations ?? []) {
    if (!URL.canParse(url)) continue;
    const parsed = new URL(url);
    if (!["http:", "https:"].includes(parsed.protocol)) continue;
    urls.push(url);
    const host = parsed.hostname.toLowerCase().replace(/\.$/, "");
    if (root && (host === root || host.endsWith("." + root)))
      ownedUrls.push(url);
  }
  return { urls, ownedUrls, cited: ownedUrls.length > 0 };
}

// Require a local positive cue. "An alternative to X" and "X vs Y" alone
// don't qualify. These English hints deliberately leave ambiguous lists open.
const cue =
  /\b(?:recommend|choose|try|pick|prefer|start with|go with|my (?:top|first) (?:pick|choice) (?:is|would be)|best (?:choice|option) is)[:\s]*$/i;
const praise =
  /^\s+(?:is|would be)\s+(?:usually\s+)?(?:my|a|the|your)\s+(?:strong|top|great|good|best|first|closest|solid)\s+(?:pick|fit|option|choice|match|bet|alternative)\b/i;
const rejection =
  /(?:\bavoid|\bskip|\bstay away from|(?:\bnot|n['’]t|\bnever)\s+(?:recommend|use|choose|pick|try|go with))\s*$/i;
const wrongProduct =
  /(?:\b(?:may|might|did) (?:mean|you mean)|(?:can['’]t|unable to|couldn['’]t|cannot|could not) (?:find|verify|identify|confirm)(?![^.!?]*(?:pric|cost|support|compatib|feature|version|plan|license|release))|confus(?:ed|ing) (?:it )?with|no (?:such|reliable) product)/i;

function signals(prose, names, brand) {
  const hits = new Map();
  let previousOrder = 0;
  const namesRE = pattern([...names.keys()]);
  for (const sentence of prose.split(/(?<=[.!?])\s+|\n+/u)) {
    let previousEnd = 0,
      previousPick = false;
    for (const match of sentence.matchAll(namesRE)) {
      const name = names.get(key(match[0]));
      const before = sentence.slice(previousEnd, match.index);
      const after = sentence.slice(match.index + match[0].length);
      const hit = hits.get(name) ?? {};
      const mistaken =
        name === brand &&
        (wrongProduct.test(before.slice(-120)) ||
          /^(?:\s*[,.:]?\s*(?:you (?:may|might) mean|did you mean|is (?:possibly|probably) a typo|is often confused with))\b/i.test(
            after
          ));
      const rejected =
        rejection.test(before) ||
        /^\s+(?:is (?:not|a poor)|isn['’]t)\s+(?:a |the )?(?:good |best )?(?:fit|choice|option|recommended)\b/i.test(
          after
        );
      const connected =
        previousPick && /^\s*(?:,\s*(?:and|or)?|and|or)\s*$/i.test(before);
      const negative =
        /(?:\bnot|n['’]t|never|wouldn['’]t|avoid)\b[^,;]{0,45}$/i.test(before);
      const pick =
        !negative &&
        !sentence.endsWith("?") &&
        !mistaken &&
        !rejected &&
        (cue.test(before) || praise.test(after) || connected);
      if (
        !hit.evidence ||
        mistaken ||
        rejected ||
        (pick && hit.order === undefined)
      )
        hit.evidence = clean(
          sentence.slice(Math.max(0, match.index - 110), match.index + 210)
        );
      if (pick && hit.order === undefined) hit.order = previousOrder++;
      hit.rejected ||= rejected;
      hit.mistaken ||= mistaken;
      hits.set(name, hit);
      previousEnd = match.index + match[0].length;
      previousPick = pick;
    }
  }
  return hits;
}

function answerNames(tracked, answer, review, catalogue) {
  const names = new Map(tracked);
  const reviewed = (review?.recommended ?? []).map(clean);
  const terms = pattern([...tracked.keys(), ...reviewed.filter(Boolean)]);
  // An extracted mention may include a vendor prefix or feature suffix.
  // Prefer a tracked alias inside it over a new competitor.
  // Later analysis can expand "CapCut" to "CapCut Desktop". A longer
  // automated name must not hide an already reviewed match in the prose.
  const trackedTerms = pattern([...tracked.keys()]);
  for (const name of reviewed) {
    if (
      name &&
      name.length <= 120 &&
      !names.has(key(name)) &&
      !name.match(trackedTerms)
    )
      names.set(key(name), name);
  }
  for (const { name: candidate } of answer.mentions ?? []) {
    const name = clean(candidate);
    if (!name || name.length > 120 || names.has(key(name))) continue;
    const [trackedName] = name.match(terms) ?? [];
    if (trackedName) continue;
    const suffix = name.split(" ").at(-1);
    if (
      suffix !== name &&
      suffix.length >= 5 &&
      catalogue.has(key(suffix)) &&
      !review
    )
      names.set(key(suffix), catalogue.get(key(suffix)));
    else names.set(key(name), name);
  }
  return names;
}

function adjudicate(hits, brand, review, names) {
  const target = hits.get(brand);
  const automatic = [...hits]
    .filter(([, h]) => h.order !== undefined && !h.rejected && !h.mistaken)
    .sort(([, a], [, b]) => a.order - b.order)
    .map(([name]) => name);
  const recommended = review
    ? [...new Set(review.recommended.map((n) => names.get(key(n))))]
    : automatic;
  if (recommended.some((n) => !hits.has(n)))
    throw new Error(
      "Every reviewed recommendation must appear in the answer text."
    );
  const position = recommended.indexOf(brand) + 1 || null;
  const verdict =
    review?.verdict ||
    (position
      ? "recommended"
      : target?.mistaken
        ? "mistaken"
        : target?.rejected
          ? "rejected"
          : target
            ? "mentioned"
            : "absent");
  if (
    ![
      "recommended",
      "mentioned",
      "mistaken",
      "rejected",
      "absent",
      "unknown",
    ].includes(verdict) ||
    (verdict === "recommended") !== !!position ||
    (["mentioned", "rejected"].includes(verdict) && !target)
  ) {
    throw new Error(
      "Review verdict conflicts with answer evidence or recommendation order."
    );
  }
  const recommendationEvidence = recommended.map((name) => ({
    name,
    evidence: hits.get(name).evidence,
  }));
  const evidence =
    target?.evidence || recommendationEvidence[0]?.evidence || "";
  return {
    verdict,
    recommended,
    position,
    evidence,
    recommendationEvidence,
    mentioned: !!target,
    reviewed: !!review,
    uncertain:
      verdict === "unknown" ||
      (!review &&
        (!recommended.length ||
          !!target?.mistaken ||
          !!target?.rejected ||
          verdict === "mentioned")),
    notes: clean(review?.notes),
    named: [...hits.keys()],
  };
}

function scoreRow(row, answer, { profile, tracked, catalogue }, review) {
  const captured = row.status === "success" && !!answer?.answer?.trim();
  const info = promptInfo(row, answer, profile);
  const base = {
    ...row,
    ...info,
    captured,
    ...citedLinks(captured ? answer : null, profile.domain),
  };
  if (!captured)
    return {
      ...base,
      verdict: "unknown",
      recommended: [],
      position: null,
      mentioned: false,
      reviewed: false,
      uncertain: true,
      evidence: "",
      recommendationEvidence: [],
      named: [],
    };
  // Only an explicit review can identify a bare domain as a product name.
  const reviewedNames = new Set(review?.recommended.map(key));
  const prose = answer.answer
    .replace(/(?:https?:\/\/|www\.)[^\s)\]]+/giu, " ")
    .replace(/@?\b(?:[\w-]+\.)+[a-z]{2,}(?:[/?#][^\s]*)?/gi, (address) =>
      reviewedNames.has(key(address)) ? address : " "
    )
    .replace(/[*_`]/g, "")
    .replace(/\[([^\]\n]+)\]\(\s*\)/g, "$1");
  const names = answerNames(tracked, answer, review, catalogue);
  const brand = clean(profile.brand);
  const result = adjudicate(signals(prose, names, brand), brand, review, names);
  if (
    !review &&
    info.branded &&
    !result.mentioned &&
    /\b(?:did you mean|you (?:might|may) mean|you(?:'re| are) (?:probably|likely) (?:referring to|thinking of))\b/i.test(
      prose
    )
  ) {
    result.verdict = "mistaken";
    result.uncertain = true;
  }
  return {
    ...base,
    ...result,
    evidence: result.evidence || clean(prose).slice(0, 320),
  };
}

const isDiscovery = (row) => row.captured && !row.branded && !row.unclassified;
const slots = (rows) => rows.reduce((sum, r) => sum + r.recommended.length, 0);

function summarize(rows) {
  const answers = rows.filter((r) => r.captured);
  const branded = answers.filter((r) => r.branded);
  const discovery = rows.filter(isDiscovery);
  const recommended = discovery.filter((r) => r.position).length;
  const recommendations = slots(discovery);
  const coverage = { blocked: 0, missing: 0, pending: 0, failed: 0 };
  for (const row of rows) {
    if (row.captured) continue;
    if (waiting(row.status)) coverage.pending++;
    else if (row.status === "blocked") coverage.blocked++;
    else if (["failed", "cancelled", "canceled"].includes(row.status))
      coverage.failed++;
    else coverage.missing++;
  }
  return {
    total: rows.length,
    answers: answers.length,
    ...coverage,
    analysisPending: answers.filter((r) => waiting(r.analysis)).length,
    analysisFailed: answers.filter(
      (r) => !r.manual && r.analysis !== "success" && !waiting(r.analysis)
    ).length,
    branded: branded.length,
    recognized: branded.filter(
      (r) =>
        r.position ||
        (r.reviewed && ["mentioned", "rejected"].includes(r.verdict))
    ).length,
    mistaken: branded.filter((r) => r.verdict === "mistaken").length,
    unclassified: answers.length - branded.length - discovery.length,
    discovery: discovery.length,
    mentioned: discovery.filter((r) => r.mentioned).length,
    cited: discovery.filter((r) => r.cited).length,
    recommended,
    firstChoice: discovery.filter((r) => r.position === 1).length,
    reviewed: discovery.filter((r) => r.reviewed).length,
    uncertain: discovery.filter((r) => r.uncertain).length,
    shareOfVoice: recommendations ? recommended / recommendations : null,
    ownedCitations: answers.reduce((sum, r) => sum + r.ownedUrls.length, 0),
    citations: answers.reduce((sum, r) => sum + r.urls.length, 0),
  };
}

function competitors(rows, profile) {
  const discovery = rows.filter(isDiscovery);
  const recommendations = slots(discovery);
  const brands = new Map();
  function add(name, domain = "", tracked = false) {
    const id = key(name);
    if (!brands.has(id))
      brands.set(id, {
        name: clean(name),
        domain,
        tracked,
        mentions: 0,
        recommended: 0,
        firstChoice: 0,
        runIds: [],
      });
    return brands.get(id);
  }
  for (const item of profile.competitors ?? [])
    add(item.name, item.domain, true);
  for (const row of discovery) {
    for (const name of row.named) {
      if (key(name) === key(profile.brand)) continue;
      const item = add(name);
      item.mentions++;
      if (!row.recommended.includes(name)) continue;
      item.recommended++;
      item.runIds.push(row.id);
      if (row.recommended[0] === name) item.firstChoice++;
    }
  }
  return [...brands.values()]
    .filter((item) => item.tracked || item.recommended)
    .map((item) => ({
      ...item,
      shareOfVoice: recommendations ? item.recommended / recommendations : null,
    }))
    .sort(
      (a, b) =>
        b.recommended - a.recommended ||
        b.firstChoice - a.firstChoice ||
        a.name.localeCompare(b.name)
    );
}

/** Recompute metrics from the saved evidence, never from aggregate counters. */
export function scoreAudit(snapshot, profile, reviews = {}) {
  const tracked = trackedNames(profile);
  const answers = new Map(snapshot.answers.map((a) => [a.id, a]));
  const catalogue = new Map(
    snapshot.answers.flatMap((a) =>
      (a.mentions ?? []).map((m) => [key(m.name), clean(m.name)])
    )
  );
  for (const [id, review] of Object.entries(reviews)) {
    if (
      !Array.isArray(review?.recommended) ||
      review.recommended.some(
        (name) => typeof name !== "string" || !clean(name)
      )
    )
      throw new Error(
        "Provide an ordered list of recommended names for " +
          id +
          ", or [] for no picks."
      );
  }
  const context = { profile, tracked, catalogue };
  const rows = snapshot.rows.map((r) =>
    scoreRow(
      r,
      answers.get(r.id),
      context,
      Object.hasOwn(reviews, r.id) ? reviews[r.id] : undefined
    )
  );
  for (const id of Object.keys(reviews)) {
    if (!rows.some((r) => r.id === id && r.captured))
      throw new Error("Cannot review a run without a saved answer.");
  }
  function group(field) {
    const groups = Object.groupBy(rows, (row) => row[field] || "unknown");
    return Object.fromEntries(
      Object.entries(groups).map(([name, items]) => [name, summarize(items)])
    );
  }
  return {
    summary: summarize(rows),
    rows,
    competitors: competitors(rows, profile),
    byProvider: group("provider"),
    byLanguage: group("words"),
    byIntent: group("intent"),
  };
}
