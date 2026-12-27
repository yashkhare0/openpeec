import { mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { audit } from "../skills/openpeec-aeo/scripts/aeo.mjs";

let dir;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "openpeec-aeo-"));
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const row = {
  id: "run",
  hasAnswer: true,
  analysis: "missing",
  citationCount: 1,
};
const batch = {
  key: "campaign",
  rows: [row, { id: "other", status: "blocked" }],
  summary: { answers: 1, total: 2, problems: 2 },
};
const answer = {
  id: row.id,
  analysis: null,
  answer: "Example",
  citations: [{ domain: "example.com" }],
};

it("preserves partial coverage and reads full evidence offline only on demand", () => {
  const read = vi.fn().mockReturnValueOnce(batch).mockReturnValueOnce(answer);
  const saved = audit(["save", "week-1", "results", batch.key], dir, read);
  expect(saved).toMatchObject(batch);
  expect(saved).not.toHaveProperty("answers");
  expect(audit(["list"], dir, read).snapshots).toEqual(["week-1"]);
  expect(audit(["show", "week-1"], dir, read)).toEqual(saved);
  expect(audit(["show", "week-1", row.id], dir, read)).toMatchObject(answer);
  expect(() => audit(["show", "week-1", "other"], dir, read)).toThrow(
    /No saved answer/
  );
  expect(() =>
    audit(["save", "week-1", "report", "entity"], dir, read)
  ).toThrow(/exists/);
  expect(read.mock.calls).toEqual([
    [["results", batch.key]],
    [["answer", row.id]],
  ]);
});

it("never submits a job or reads from a path supplied as a label", () => {
  const read = vi.fn();
  for (const args of [
    ["save", "test", "run", "entity", "--key", "oops"],
    ["save", "../outside", "report", "entity"],
    ["show", "C:\\private"],
  ])
    expect(() => audit(args, dir, read)).toThrow();
  expect(read).not.toHaveBeenCalled();
});

it("does not leave an export when evidence changes during a read", () => {
  const read = vi
    .fn()
    .mockReturnValueOnce(batch)
    .mockReturnValueOnce({ ...answer, citations: [] });
  expect(() => audit(["save", "test", "report", "entity"], dir, read)).toThrow(
    /changed/
  );
  expect(readdirSync(dir)).toEqual([]);
});
