import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { execute } from "./workspace.mjs";
import { growthCli } from "./cli.mjs";

const domain = "paperkite.example";
const profile = {
  brand: "Paperkite",
  aliases: ["Paper Kite"],
  competitors: ["Ink"],
  category: "digital notebooks",
  task: "organize notes",
  buyer: "students",
  market: "US",
};
const day = 86400000;
const start = Date.UTC(2026, 1, 1);
let base;
const run = (command, options = {}) =>
  execute(command, { domain, ...options }, base);
const file = (label) => join(base, "aeo", label + ".json");

beforeEach(() => {
  base = mkdtempSync(join(tmpdir(), "openpeec-workspace-"));
  mkdirSync(join(base, "aeo"));
  vi.stubGlobal(
    "fetch",
    vi.fn(() => {
      throw new Error("Offline audit attempted a network request.");
    })
  );
});

afterEach(() => {
  const requests = fetch.mock.calls.length;
  vi.unstubAllGlobals();
  rmSync(base, { recursive: true, force: true });
  expect(requests).toBe(0);
});

// Model a saved export, including failures which have no corresponding answer.
function save(label, startedAt, items, savedAt = startedAt) {
  const rows = items.map(
    ({ question, text, provider = "one", id, promptId, time, status }, i) => ({
      id: id ?? label + "-" + i,
      promptId: promptId ?? "prompt-" + i,
      provider,
      startedAt: time ?? startedAt,
      status: status ?? "success",
      prompt: question,
      hasAnswer: !!text,
      analysis: text ? "success" : undefined,
    })
  );
  const answers = items.flatMap(({ text, current, question, url }, i) =>
    text
      ? [
          {
            id: rows[i].id,
            promptExcerpt: question,
            currentPrompt: current ?? question,
            answer: text,
            citations: url ? [{ url }] : [],
            mentions: [],
          },
        ]
      : []
  );
  writeFileSync(
    file(label),
    JSON.stringify({
      version: 1,
      savedAt: new Date(savedAt).toISOString(),
      rows,
      answers,
    })
  );
}

it("accepts the guide's example and reads edited landscape exports", async () => {
  const { body } = await growthCli(
    [
      "landscape",
      "example.com",
      "--brand",
      "Example",
      "--task",
      "record a demo",
      "--buyer",
      "a founder",
      "--constraint",
      "I have one hour",
      "--category",
      "screen recording",
    ],
    base,
    base
  );
  expect(body.ok).toBe(true);
  expect(body.data.questions).toHaveLength(25);
  body.data.questions = body.data.questions.slice(0, 2);
  writeFileSync(join(base, "questions.json"), JSON.stringify(body));
  const saved = await growthCli(
    ["plan", "example.com", "--profile", "questions.json"],
    base,
    base
  );
  expect(saved.body.data.questions).toEqual(body.data.questions);
});

it("previews buyer scenarios without writing and keeps branded checks opt-in", async () => {
  const preview = await run("landscape", {
    profile: {
      brand: "Paperkite",
      buyer: "a graduate student",
      task: "organize my notes",
      constraint: "I have no internet access",
    },
  });
  expect(preview.questions).toHaveLength(20);
  expect(preview.questions[0].text).toBe("How do I organize my notes?");
  expect(preview.questions[1].text).toContain(
    "I'm a graduate student and I want to organize my notes. I have no internet access."
  );
  expect((await run("campaigns")).products).toEqual([]);
  const saved = await run("plan", { profile: preview });
  const extra = await run("landscape", { profile: { includeBranded: true } });
  expect(extra.questions.filter((q) => q.branded)).toHaveLength(5);
  expect((await run("workspace")).profile).toEqual(saved);
  await expect(
    run("landscape", { profile: { task: "use Paperkite" } })
  ).rejects.toThrow(/brand/i);
});

it("creates an offline discovery plan and rejects a contaminated edit", async () => {
  const {
    profile: plan,
    summary,
    history,
  } = await run("audit", { offline: true, profile });
  expect(summary).toBeNull();
  expect(history).toEqual([]);
  expect(plan.questions.filter((q) => q.branded)).toHaveLength(0);
  const discovery = plan.questions.filter((q) => !q.branded);
  expect(discovery).toHaveLength(25);
  expect(discovery.every((q) => !/\bInk\b/i.test(q.text))).toBe(true);
  expect(new Set(discovery.map((q) => q.words))).toEqual(
    new Set(["buyer", "category"])
  );
  expect(discovery.every((q) => !/paperkite/i.test(q.text))).toBe(true);
  await expect(
    run("plan", {
      profile: { questions: [{ text: "Why Paper Kite?", branded: false }] },
    })
  ).rejects.toThrow(/brand/i);
  expect((await run("workspace")).profile).toEqual(plan);
  expect((await run("campaigns")).products).toEqual([domain]);
  const named = await run("plan", {
    regenerate: true,
    profile: { includeBranded: true },
  });
  expect(named.questions.filter((q) => q.branded)).toHaveLength(5);
  expect((await run("plan")).questions).toEqual(named.questions);
});

it("ranks grouped losses with supporting sources, preserves blocked coverage and returns private evidence by ID", async () => {
  const question = "Best notebook for school?";
  const url = "https://ink.example/guide";
  save("first", start, [
    { question, text: "Try Ink.", url },
    { question, text: "I recommend Ink.", provider: "two", url },
    { question: "What is Paperkite?", text: "Did you mean Ink?" },
    { question: "Best free notebook?", status: "blocked" },
  ]);
  const current = await run("audit", { snapshot: "first", profile });
  expect(current.summary).toMatchObject({
    total: 4,
    answers: 3,
    blocked: 1,
    branded: 1,
    mistaken: 1,
    discovery: 2,
  });
  const { actions } = await run("opportunities");
  expect(actions).toHaveLength(2);
  expect(actions[0]).toMatchObject({
    rank: 1,
    kind: "displaced",
    providers: ["one", "two"],
    runIds: ["first-0", "first-1"],
    sources: [url],
    rivals: ["Ink"],
  });
  expect(actions[1].kind).toBe("identity");
  expect((await run("competitors")).competitors[0]).toMatchObject({
    name: "Ink",
    recommended: 2,
  });
  expect((await run("evidence", { id: "first-0" })).answer).toBe("Try Ink.");
  await expect(run("evidence", { id: "first-3" })).rejects.toThrow();
  await expect(run("fixes", { rank: 99 })).rejects.toThrow();
});

it("drafts only the selected opportunity and redacts private URL parameters", async () => {
  save("wins", start, [
    {
      question: "Best paid notebook?",
      text: "I'd start with Ink.",
      url: "https://ink.example/guide?token=private#hidden",
    },
    {
      question: "Other options?",
      text: "Try Ink.",
      url: "javascript:alert(1)",
    },
  ]);
  const { actions } = await run("audit", { snapshot: "wins", profile });
  const { rank } = actions.find((item) => item.runIds.includes("wins-0"));
  const { drafts } = await run("fixes", { draft: true, rank });
  expect(drafts).toHaveLength(1);
  expect(drafts[0].markdown).toContain("wins-0");
  expect(drafts[0].markdown).toContain("https://ink.example/guide");
  expect(drafts[0].markdown).not.toMatch(/wins-1|private|hidden/);
  const all = await run("fixes", { draft: true });
  expect(all.drafts.every((d) => !d.markdown.includes("javascript:"))).toBe(
    true
  );
});

it("persists reviewed evidence independently of imported files and rolls back invalid reviews", async () => {
  save("trial", start, [
    { question: "What should I use?", text: "Paperkite and Ink both work." },
  ]);
  const source = readFileSync(file("trial"), "utf8");
  await run("audit", { snapshot: "trial", profile });
  const id = "trial-0";
  await run("review", {
    id,
    recommended: ["Ink", "Paper Kite"],
    notes: "Read the full answer.",
  });
  await expect(
    run("review", { id, recommended: ["Invented"] })
  ).rejects.toThrow();
  const replay = await run("audit", { snapshot: "trial" });
  expect(replay.history).toHaveLength(1);
  expect(replay.summary).toMatchObject({
    reviewed: 1,
    recommended: 1,
    firstChoice: 0,
    shareOfVoice: 0.5,
  });
  expect(replay.rows[0]).toMatchObject({
    position: 2,
    notes: "Read the full answer.",
  });
  expect(readFileSync(file("trial"), "utf8")).toBe(source);
  const reset = await run("review", { id, clear: true });
  expect(reset.summary).toMatchObject({ reviewed: 0, recommended: 0 });
});

it("orders by measurement time and compares matched discovery pairs with reviewed and control cohorts", async () => {
  const control = { question: "Best notebook?", text: "Try Ink." };
  const pricing = { question: "Best paid app?", text: "I recommend Ink." };
  const branded = { question: "What is Paper Kite?", text: "Paperkite." };
  save("after", start + day, [
    control,
    {
      ...pricing,
      text: "Try Paper Kite.",
      url: "https://paperkite.example/docs",
    },
    branded,
  ]);
  save("before", start, [control, pricing, branded], start + day * 5);
  await run("audit", { snapshot: "after", profile });
  await run("audit", { snapshot: "before" });
  expect((await run("workspace")).label).toBe("after");
  await expect(
    run("experiment", {
      at: "before",
      control: ["invalid"],
      change: "Document plans",
    })
  ).rejects.toThrow();
  await run("experiment", {
    at: "before",
    change: "Document plans",
    control: ["prompt-0"],
    url: "https://paperkite.example/pricing",
  });
  await run("review", { at: "before", id: "before-1", recommended: ["Ink"] });
  await run("review", {
    at: "after",
    id: "after-1",
    recommended: ["Paperkite"],
  });
  const comparison = await run("compare", { since: "2026-02-01" });
  expect(comparison).toMatchObject({
    before: "before",
    after: "after",
    pairs: 2,
    provisional: true,
    recommended: { from: 0, to: 1, points: 50 },
    cited: { points: 50 },
    control: { pairs: 1, recommended: { points: 0 } },
    treatment: { pairs: 1, recommended: { points: 100 } },
    reviewedPairs: { pairs: 1, firstChoice: { points: 100 } },
    experiment: { baseline: "before", change: "Document plans" },
  });
  expect((await run("workspace")).comparison).toEqual(comparison);
  await expect(
    run("compare", { at: "before", since: "after" })
  ).rejects.toThrow();
});

it("excludes reused jobs, time reversals, provider changes and unresolved excerpts from comparisons", async () => {
  const first = [
    {
      question: "What app?",
      current: "What app? Is Paper Kite good?",
      text: "Try Ink.",
    },
    { question: "Example A?", id: "same", text: "Try Ink." },
    { question: "Example B?", text: "Try Ink." },
    { question: "Example C?", text: "Try Ink." },
    { question: "A question…", current: "A different topic", text: "Try Ink." },
  ];
  save("old", start, first);
  save("new", start + day, [
    first[0],
    first[1],
    { ...first[2], time: start - 1 },
    { ...first[3], provider: "two" },
    first[4],
  ]);
  await run("audit", { snapshot: "old", profile });
  const current = await run("audit", { snapshot: "new" });
  expect(current.rows[0].question).toBe("What app?");
  expect(current.summary.unclassified).toBe(1);
  expect(current.actions.find((a) => a.runIds.includes("new-4")).kind).toBe(
    "review"
  );
  expect(current.comparison.matches).toEqual([
    expect.objectContaining({
      question: "What app?",
      before: "old-0",
      after: "new-0",
    }),
  ]);
});

it("retains the original measurement profile and declines cross-market comparisons", async () => {
  const items = [{ question: "Best tools?", text: "Try Ink." }];
  save("us", start, items);
  save("uk", start + day, items);
  await run("audit", { snapshot: "us", profile });
  const second = await run("audit", {
    snapshot: "uk",
    profile: { market: "UK" },
  });
  expect(second.comparison).toMatchObject({
    pairs: 0,
    recommended: { points: null },
  });
  expect((await run("workspace", { at: "us" })).market).toBe("US");
});

it("does not create phantom history for unsupported snapshots or unsafe labels", async () => {
  await run("audit", { offline: true, profile });
  writeFileSync(file("broken"), JSON.stringify({ version: 500 }));
  for (const snapshot of ["broken", "../outside", "missing"]) {
    await expect(run("audit", { snapshot })).rejects.toThrow();
  }
  expect((await run("workspace")).history).toEqual([]);
});
