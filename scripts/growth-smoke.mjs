import { strict as assert } from "node:assert";
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import { chromium } from "playwright";
import { createServer } from "vite";

// Keep fixtures separate from all real products, even on a developer's machine.
const root = mkdtempSync(join(tmpdir(), "openpeec-growth-"));
const browser = await chromium.launch();
process.env.HOME = process.env.USERPROFILE = root;
assert.equal(homedir(), root);
const server = await createServer({
  server: { host: "127.0.0.1", port: 0, open: false, strictPort: false },
  logLevel: "error",
});
try {
  await server.listen();
  const page = await browser.newPage({
    viewport: { width: 1280, height: 840 },
  });
  page.setDefaultTimeout(45000);
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => {
    if (m.type() === "error") errors.push(m.text());
  });
  const button = (name) => page.getByRole("button", { name, exact: true });
  const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
  await page.goto(server.resolvedUrls.local[0] + "?page=growth", {
    timeout: 120000,
  });
  await page.getByLabel("Product name").fill("Paperkite");
  await page.getByLabel("Website", { exact: true }).fill("paperkite.example");
  await page.getByLabel("Category").fill("digital notebooks");
  await page
    .getByLabel("What does the buyer want to do?")
    .fill("keep class notes");
  await page.getByLabel("Competitors").fill("Ink");
  await page.getByRole("checkbox").uncheck();
  await button("Create audit").click();
  await tab("Run plan");
  await page.getByLabel("Target buyer").fill("a college student");
  await page.getByLabel("What makes it difficult?").fill("I study offline");
  page.once("dialog", (dialog) => dialog.accept());
  await button("Draft landscape").click();

  await page
    .getByText("Review your draft questions, then save the plan to use them.")
    .waitFor();
  await button("Save plan").first().click();
  await page.getByText("Saved 25 questions.").waitFor();
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button("Download questions").click(),
  ]);
  const pack = JSON.parse(
    await (
      await import("node:fs/promises")
    ).readFile(await download.path(), "utf8")
  );
  assert.equal(pack.questions.length, 25);
  assert.ok(
    JSON.stringify(pack.questions).includes(
      "I'm a college student and I want to keep class notes. I study offline."
    )
  );
  assert.ok(
    pack.questions.every((q) => !/paperkite|\bink\b/i.test(q.question))
  );
  const upload = async (date, text) => {
    Object.assign(pack.questions[0], {
      answer: text,
      urls: ["https://ink.example/guide"],
      collectedAt: date,
    });
    const response = page.waitForResponse(
      (r) =>
        r.url().endsWith("/local-growth") &&
        r.request().postDataJSON().command === "workspace"
    );
    await page.getByLabel("Import completed file").setInputFiles({
      name: "test.json",
      mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(pack)),
    });
    await response;
    await page.getByText("Saved 1 manual answer.").waitFor();
  };
  await upload("2025-01-03T08:30:00Z", "I recommend Ink.");
  await tab("Answers");
  await page.getByText("absent", { exact: true }).first().click();
  await page
    .getByLabel("Evidence or correction")
    .fill("Verified the first recommendation.");
  await button("Save review").click();
  await page.getByRole("dialog").waitFor({ state: "hidden" });
  await page.reload();
  await page.getByText("Show how you compare with Ink").click();
  await button("Draft offline").click();
  assert.match(
    await page.getByLabel("Private draft").inputValue(),
    /Paperkite/
  );
  await page.keyboard.press("Escape");
  await tab("Experiments");
  await page.getByLabel("What changed?").fill("Added a setup example");
  await button("Record change").click();
  await page.getByText("Added a setup example").waitFor();
  await tab("Run plan");
  await upload("2025-01-10T08:30:00Z", "I recommend Paperkite.");
  await tab("Experiments");
  await page
    .getByText(/1 matched answer/)
    .first()
    .waitFor();
  await page.getByText("100 pp", { exact: true }).first().waitFor();
  await tab("Overview");
  const [brief] = await Promise.all([
    page.waitForEvent("download"),
    button("Download audit").click(),
  ]);
  assert.match(brief.suggestedFilename(), /audit\.txt$/);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const title of [
    "Overview",
    "Answers",
    "Competitors",
    "Website",
    "Experiments",
    "Run plan",
  ]) {
    await tab(title);
    assert.ok(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      ),
      title + " overflows the viewport"
    );
  }
  assert.deepEqual(errors, []);
  console.log(
    "Growth smoke passed. Created a product, imported two runs, reviewed, drafted, recorded a change, compared, exported and checked mobile layout."
  );
} finally {
  await browser.close();
  await server.close();
  rmSync(root, { recursive: true, force: true });
}
