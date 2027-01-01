/// <reference types="vite/client" />
import { convexTest } from "convex-test";
import { expect, test } from "vitest";
import { internal } from "./_generated/api";
import schema from "./schema";

const modules = import.meta.glob("./**/*.ts");

test("the final excerpt page completes even with a nonempty terminal cursor", async () => {
  const t = convexTest(schema, modules);
  const marker = await t.run((ctx) =>
    ctx.db.insert("schemaMigrations", {
      name: "prompt_run_prompt_excerpt_v1",
      startedAt: Date.now(),
    })
  );
  const page = internal.migrations.backfillPromptRunExcerptPage;
  expect(await t.mutation(page, { cursor: null, patchedTotal: 7 })).toEqual({
    done: true,
    patchedTotal: 7,
  });
  // A second chain queued before a backend restart must leave the count intact.
  await t.mutation(page, { cursor: null, patchedTotal: 0 });
  expect(await t.run((ctx) => ctx.db.get(marker))).toMatchObject({
    patchedRuns: 7,
    completedAt: expect.any(Number),
  });
  expect(
    await t.mutation(internal.migrations.kickPromptRunExcerptBackfill, {})
  ).toMatchObject({ status: "already_done" });
  expect(
    await t.run((ctx) => ctx.db.system.query("_scheduled_functions").collect())
  ).toHaveLength(0);
});
