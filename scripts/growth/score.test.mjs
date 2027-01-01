import { expect, it } from "vitest";
import { scoreAudit } from "./score.mjs";

const profile = {
  brand: "Paperkite",
  aliases: ["Paper Kite"],
  domain: "paperkite.example",
  competitors: [
    { name: "Ink", domain: "ink.example", aliases: ["Ink Pro"] },
    { name: "Staple", domain: "staple.example" },
  ],
  questions: [
    { text: "How do I take notes?", words: "buyer", branded: false },
    { text: "Best note apps?", words: "category", branded: false },
  ],
};

function fixture(...items) {
  const rows = items.map((item, index) => ({
    id: String(index),
    prompt: "Best note apps?",
    provider: "engine",
    status: "success",
    analysis: "success",
    ...item.row,
  }));
  const answers = items.flatMap((item, i) =>
    item.text
      ? [
          {
            id: rows[i].id,
            answer: item.text,
            currentPrompt: item.prompt,
            mentions: item.mentions ?? [],
            citations: (item.urls ?? []).map((url) => ({ url })),
          },
        ]
      : []
  );
  return { rows, answers };
}

it("preserves reviewed picks when later analysis expands a product name", () => {
  const snap = fixture({ text: "Try CapCut Desktop or Loom." });
  const reviews = { 0: { recommended: ["CapCut"] } };
  const prior = scoreAudit(snap, profile, reviews).rows[0];
  snap.answers[0].mentions = [{ name: "CapCut Desktop" }, { name: "Loom" }];
  const row = scoreAudit(snap, profile, reviews).rows[0];
  expect(row.recommended).toEqual(["CapCut"]);
  expect(row.recommendationEvidence).toEqual(prior.recommendationEvidence);
  expect(row.named).toContain("Loom");
});

it("accepts reviewed domain-shaped product names in prose but excludes addresses", () => {
  const reviews = { 0: { recommended: ["Axiom.ai"] } };
  const snap = fixture({ text: "Try Axiom.ai for browser workflows." });
  expect(scoreAudit(snap, profile, reviews).rows[0].recommended).toEqual([
    "Axiom.ai",
  ]);
  for (const address of [
    "https://axiom.ai",
    "www.axiom.ai",
    "axiom.ai/docs",
    "info@axiom.ai",
    "[Docs](https://axiom.ai)",
  ]) {
    expect(() =>
      scoreAudit(fixture({ text: address }), profile, reviews)
    ).toThrow(/appear/);
  }
});

it("keeps unavailable answers out of discovery and preserves incomplete analysis", () => {
  const snap = fixture(
    { row: { status: "missing" } },
    { row: { status: "queued" } },
    { row: { status: "blocked" } },
    { row: { status: "failed" } },
    { row: { status: "deleted" } },
    { row: { analysis: "missing" }, text: "No suggestions." },
    { row: { analysis: "running" }, text: "I recommend Paper Kite." }
  );
  const { summary, rows } = scoreAudit(snap, profile);
  expect(summary).toMatchObject({
    total: 7,
    answers: 2,
    discovery: 2,
    blocked: 1,
    failed: 1,
    pending: 1,
    missing: 2,
    analysisPending: 1,
    analysisFailed: 1,
    mentioned: 1,
    recommended: 1,
    firstChoice: 1,
  });
  expect(rows[2]).toMatchObject({ verdict: "unknown", captured: false });
});

it("treats citations as links, excluding lookalikes, code examples and prose URLs", () => {
  const urls = [
    "https://docs.paperkite.example/install",
    "https://paperkite.example/",
    "https://paperkite.example.evil.org",
    "https://notpaperkite.example/",
  ];
  const snap = fixture(
    { text: "See https://paperkite.example/ or (paperkite.example).", urls },
    {
      text: "Try PaperKitePlus.",
      urls: ["javascript:alert(1)", "https://paperkite.example@evil.org"],
    }
  );
  const { summary, rows } = scoreAudit(snap, profile);
  expect(summary).toMatchObject({
    citations: 5,
    cited: 1,
    ownedCitations: 2,
    mentioned: 0,
    shareOfVoice: null,
  });
  expect(rows[0]).toMatchObject({
    urls,
    ownedUrls: urls.slice(0, 2),
    cited: true,
    verdict: "absent",
  });
});

it("keeps prompted recognition and mistaken identity separate, even when intent is mislabeled", () => {
  const snap = fixture(
    {
      row: { prompt: "What is Paper Kite?" },
      text: "I couldn't identify a product named Paperkite. Try Ink.",
    },
    { row: { intent: "brand_factual" }, text: "Paperkite is a note app." },
    {
      row: { prompt: "Best note…" },
      prompt: "Changed question",
      text: "Try Paperkite.",
    },
    {
      row: { prompt: "Best note…" },
      prompt: "Best note apps?",
      text: "Use any app.",
    }
  );
  const { summary, rows } = scoreAudit(snap, profile, {
    1: { recommended: [], verdict: "mentioned", notes: "Verified category." },
  });
  expect(summary).toMatchObject({
    branded: 2,
    recognized: 1,
    mistaken: 1,
    discovery: 1,
    unclassified: 1,
    mentioned: 0,
  });
  expect(rows[0].verdict).toBe("mistaken");
  expect(rows[0].evidence).toContain("couldn't identify");
  expect(rows[1]).toMatchObject({
    verdict: "mentioned",
    reviewed: true,
    notes: "Verified category.",
  });
});

it("finds grounded suggestions, not the comparison target, and splits by engine and wording", () => {
  const snap = fixture(
    {
      text: "As an alternative to Staple, I'd start with Ink Pro or Paper Kite. Try Ink again.",
    },
    {
      row: { provider: "second", prompt: "How do I take notes?" },
      text: "Binder is the closest match to Paperkite. Avoid Paperkite.",
      mentions: [{ name: "Binder" }],
    },
    { text: "I wouldn't recommend Paper Kite. Ink also exists." }
  );
  const { rows, summary, competitors, byProvider, byLanguage } = scoreAudit(
    snap,
    profile
  );
  expect(rows[0]).toMatchObject({
    position: 2,
    recommended: ["Ink", "Paperkite"],
    reviewed: false,
  });
  expect(rows[1].verdict).toBe("rejected");
  expect(rows[2]).toMatchObject({ verdict: "rejected", recommended: [] });
  expect(summary).toMatchObject({
    recommended: 1,
    firstChoice: 0,
    shareOfVoice: 1 / 3,
  });
  expect(competitors).toContainEqual(
    expect.objectContaining({
      name: "Binder",
      tracked: false,
      firstChoice: 1,
      runIds: ["1"],
    })
  );
  expect(competitors).toContainEqual(
    expect.objectContaining({
      name: "Staple",
      tracked: true,
      mentions: 1,
      recommended: 0,
    })
  );
  expect(byLanguage.buyer.answers).toBe(1);
  expect(byProvider.engine.answers).toBe(2);
});

it("honors ordered review evidence and explicit no-pick lists without mutating input", () => {
  const snap = fixture(
    { text: "Ink and Paper Kite are both featured." },
    { text: "Try Paper Kite." }
  );
  const original = structuredClone(snap);
  const result = scoreAudit(snap, profile, {
    0: { recommended: ["Paper Kite", "Paperkite", "Ink"] },
    1: { recommended: [] },
  });
  expect(result.summary).toMatchObject({
    reviewed: 2,
    recommended: 1,
    firstChoice: 1,
    uncertain: 0,
    shareOfVoice: 0.5,
  });
  expect(result.rows[0].recommended).toEqual(["Paperkite", "Ink"]);
  expect(result.rows[1].verdict).toBe("mentioned");
  expect(snap).toEqual(original);
});

it("rejects contradictory or ungrounded reviews", () => {
  const snap = fixture({ text: "Try Ink." });
  expect(() =>
    scoreAudit(snap, profile, { 0: { recommended: ["Paperkite"] } })
  ).toThrow(/appear/);
  expect(() =>
    scoreAudit(snap, profile, {
      0: { recommended: [], verdict: "recommended" },
    })
  ).toThrow(/conflicts/);
  expect(() =>
    scoreAudit(snap, profile, { "no-id": { recommended: [] } })
  ).toThrow(/saved answer/);
});

it("keeps ambiguous corrections and pricing caveats distinct from endorsements", () => {
  const snap = fixture(
    { row: { prompt: "What is Paper Kite?" }, text: "Did you mean Ink?" },
    { text: "I couldn't verify the price of Paperkite." },
    { text: "Would you recommend Paperkite?" },
    { text: "I recommend [Paper Kite](https://paperkite.example)." }
  );
  const { rows } = scoreAudit(snap, profile);
  expect(rows.map((r) => r.verdict)).toEqual([
    "mistaken",
    "mentioned",
    "mentioned",
    "recommended",
  ]);
  expect(rows[0].evidence).toContain("Did you mean");
  expect(rows[0].uncertain).toBe(true);
});

it("consolidates repeated untracked suggestions without counting incidental names", () => {
  const snap = fixture(
    { text: "Try Binder or Ink.", mentions: [{ name: "Binder" }] },
    {
      text: "Binder is a good choice. Leaflet also exists.",
      mentions: [{ name: "MyCompany Binder" }, { name: "Leaflet" }],
    }
  );
  const { competitors } = scoreAudit(snap, profile);
  expect(competitors.filter((c) => !c.tracked)).toEqual([
    expect.objectContaining({
      name: "Binder",
      recommended: 2,
      firstChoice: 2,
      shareOfVoice: 2 / 3,
    }),
  ]);
});
