import { afterEach, expect, it, vi } from "vitest";
import {
  normalizeAnalysis,
  processClaimedAnalysis,
} from "./process-run-mention-analyses.mjs";

const claimed = {
  run: { responseText: "Acme makes software." },
  analysisId: "job",
  startedAt: 123,
  trackedEntities: [{ id: "tracked", name: "Acme" }],
};

afterEach(() => vi.unstubAllGlobals());

it("omits nullable model fields and unrecognized tracked IDs before saving", () => {
  const result = normalizeAnalysis(
    {
      mentions: [
        { name: "Acme", trackedEntityId: "tracked", kind: "brand" },
        { name: "Example", trackedEntityId: null, slug: null, kind: null },
        { name: "Other", trackedEntityId: "made-up" },
      ],
      warnings: [],
    },
    claimed
  );
  expect(result.mentions).toStrictEqual([
    { name: "Acme", trackedEntityId: "tracked", kind: "brand" },
    { name: "Example" },
    { name: "Other" },
  ]);
});

it("does not treat a malformed answer as a successful analysis with no mentions", async () => {
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      Response.json({
        choices: [{ message: { content: "{}" } }],
      })
    )
  );
  const client = { mutation: vi.fn() };
  await expect(
    processClaimedAnalysis(
      client,
      { model: "test", baseUrl: "http://localhost" },
      claimed
    )
  ).rejects.toThrow("invalid mention analysis");
  expect(client.mutation.mock.calls[0][1]).toMatchObject({
    analysisId: "job",
    startedAt: 123,
    status: "failed",
  });
});
