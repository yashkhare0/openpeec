import fs from "node:fs/promises";
import { afterEach, expect, it, vi } from "vitest";
import { getProviderAdapter } from "./providers/index.mjs";
import { runMonitor } from "./run-monitor.mjs";

vi.mock("./interstitial-handler.mjs", () => ({
  dismissInterstitials: async () => 0,
}));

afterEach(() => vi.restoreAllMocks());

function fixture(flow) {
  const provider = getProviderAdapter("openai");
  vi.spyOn(provider, "runPromptFlow").mockResolvedValue(flow);
  vi.spyOn(provider, "prepareForExtraction").mockResolvedValue({});
  vi.spyOn(fs, "mkdir").mockResolvedValue(undefined);
  vi.spyOn(fs, "statfs").mockResolvedValue({ bavail: 1e6, bsize: 4096 });
  vi.spyOn(fs, "mkdtemp").mockResolvedValue("mock-evidence");
  vi.spyOn(fs, "writeFile").mockRejectedValue(new Error("disk full"));
  const page = {
    on: vi.fn(),
    video: () => null,
    goto: async () => null,
    url: () => "https://provider.invalid/login",
    evaluate: vi
      .fn()
      .mockResolvedValueOnce("test browser")
      .mockRejectedValue(new Error("page closed")),
    waitForTimeout: async () => {},
    content: async () => "<main></main>",
    screenshot: vi.fn().mockRejectedValue(new Error("screenshot unavailable")),
    close: vi.fn().mockResolvedValue(undefined),
  };
  const context = {
    tracing: {
      start: async () => {},
      stop: vi.fn().mockRejectedValue(new Error("trace failed")),
    },
    newPage: async () => page,
    pages: () => [page],
  };
  const run = () =>
    runMonitor(
      {
        provider: "openai",
        sessionMode: "guest",
        browser: { engine: "playwright" },
        navigation: { url: "https://provider.invalid/answer", domainHops: [] },
        assertions: { urlIncludes: "/answer" },
        prompt: { text: "test" },
      },
      { browserSession: { context, warnings: [] } }
    );
  return { run, page, context };
}

it("keeps a stable answer and citations through final extraction and evidence failures", async () => {
  const { run, page, context } = fixture({
    status: "success",
    promptSubmitted: true,
    stableAnswer: {
      pageTitle: "Answer",
      finalUrl: "https://provider.invalid/answer",
      responseText: "A stable answer",
      citations: [
        {
          domain: "example.com",
          url: "https://example.com/",
          position: 1,
          qualityScore: 95,
        },
      ],
    },
  });
  const result = await run();
  expect(result).toMatchObject({
    status: "success",
    responseText: "A stable answer",
    sourceCount: 1,
    evidencePath: null,
  });
  expect(result.citations).toHaveLength(1);
  expect(result.output.artifacts).toMatchObject({
    trace: null,
    screenshot: null,
    network: null,
  });
  expect(result.warnings.join(" ")).toContain("disk full");
  expect(context.tracing.stop).toHaveBeenCalledOnce();
  expect(page.close).toHaveBeenCalledOnce();
});

it("preserves a provider block on a redirect and skips evidence on a nearly full disk", async () => {
  const { run, page } = fixture({
    status: "blocked",
    summary: "Login required",
  });
  fs.statfs.mockResolvedValue({ bavail: 1, bsize: 4096 });
  const result = await run();
  expect(result).toMatchObject({
    status: "blocked",
    responseSummary: "Login required",
    citations: [],
  });
  expect(result.visibilityScore).toBeUndefined();
  expect(page.screenshot).not.toHaveBeenCalled();
  expect(page.close).toHaveBeenCalledOnce();
});
