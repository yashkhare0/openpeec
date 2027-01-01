import { afterEach, expect, it, vi } from "vitest";
import { cli, summarize } from "./openpeec.mjs";
const connect =
  (query, mutation = vi.fn()) =>
  async () => ({ query, mutation });
const okRow = {
  status: "success",
  hasAnswer: true,
  analysis: "success",
  citationCount: 3,
  ownedCitationCount: 0,
  mentionCount: 2,
};
afterEach(() => vi.useRealTimers());

it("prints machine help and rejects ambiguous writes offline", async () => {
  const client = vi.fn();
  expect((await cli([], client)).body.data.commands.run).toContain("--dry-run");
  for (const argv of [
    ["run", "demo"],
    ["run", "demo", "--providers", "openai"],
    ["run", "demo", "--providers", "openai", "--key", "k", "--dry-run"],
    ["results", "batch", "--wait", "-1"],
    ["report", "demo", "--wait", "1"],
    ["status", "unexpected"],
    ["run", "demo", "--providers", "openai", "--key", "x", "--key", "y"],
  ]) {
    expect((await cli(argv, client)).code).toBe(2);
  }
  expect(client).not.toHaveBeenCalled();
});

it("teaches landscape research in offline help and the guide", async () => {
  const connect = vi.fn();
  for (const args of [["--guide"], ["guide", "--json"]]) {
    const result = await cli(args, connect);
    expect(result.body.data.text).toContain("How do I turn a screen recording");
    expect(result.body.data.text).toContain("2/8");
  }
  const topic = await cli(["landscape", "--help"], connect);
  expect(topic.body.data.usage).toContain("--constraint");
  expect(topic.body.data.description).toContain("without saving");
  expect(connect).not.toHaveBeenCalled();
});

it("previews the exact selection without queuing a browser", async () => {
  const write = vi.fn();
  const read = vi
    .fn()
    .mockResolvedValueOnce([{ _id: "e", slug: "demo", active: true }])
    .mockResolvedValueOnce([{ _id: "a" }, { _id: "b" }])
    .mockResolvedValueOnce([{ slug: "openai", active: true }]);
  const result = await cli(
    [
      "run",
      "demo",
      "--prompt",
      "b",
      "--providers",
      "openai,openai",
      "--dry-run",
    ],
    connect(read, write)
  );
  expect(result.body.data).toMatchObject({
    pairs: 1,
    promptIds: ["b"],
    dryRun: true,
  });
  expect(write).not.toHaveBeenCalled();
});

it("keeps literal brand mentions separate and counts failures outside answer denominators", () => {
  expect(
    summarize([
      { ...okRow, intent: "brand_factual" },
      { ...okRow, intent: "recommendation", mentionCount: 0 },
      { status: "blocked" },
      { status: "missing" },
      { status: "queued" },
    ])
  ).toMatchObject({
    total: 5,
    answers: 2,
    answersWithMention: 1,
    citations: 6,
    ownedCitations: 0,
    problems: 2,
    pending: 1,
    brandFactual: { answersWithMention: 1 },
    otherIntents: { answersWithMention: 0 },
  });
});

it("waits for analysis, resumes on timeout and exposes terminal failures", async () => {
  vi.useFakeTimers();
  const poll = vi.fn().mockResolvedValue([{ ...okRow, analysis: "running" }]);
  const result = cli(["results", "batch", "--wait", "2"], connect(poll));
  await vi.advanceTimersByTimeAsync(2000);
  expect(await result).toMatchObject({
    code: 3,
    body: {
      data: {
        resume: ["results", "batch", "--wait", "120"],
        summary: { answers: 1, pending: 1 },
      },
    },
  });
  poll.mockResolvedValueOnce([okRow]);
  expect((await cli(["results", "batch"], connect(poll))).code).toBe(0);
  for (const row of [
    { status: "failed" },
    { status: "blocked" },
    { status: "deleted" },
    { ...okRow, analysis: "failed" },
  ]) {
    poll.mockResolvedValueOnce([row]);
    expect((await cli(["results", "batch"], connect(poll))).code).toBe(4);
  }
});

it("returns only answer evidence and never raw provider internals or transport errors", async () => {
  const detail = {
    run: {
      status: "success",
      responseText: "Hello",
      output: "private",
      sessionProfileDir: "private",
    },
    mentions: [],
    citations: [],
  };
  const out = await cli(
    ["answer", "123"],
    connect(async () => detail)
  );
  expect(out.body.data.answer).toBe("Hello");
  expect(JSON.stringify(out)).not.toContain("private");
  const failure = await cli(["entities"], async () => {
    throw new Error("private");
  });
  expect(failure.code).toBe(1);
  expect(JSON.stringify(failure)).not.toContain("private");
});
