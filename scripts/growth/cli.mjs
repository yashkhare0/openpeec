import { parseArgs } from "node:util";
import { resolve } from "node:path";
import { readFileSync } from "node:fs";
import { setTimeout as delay } from "node:timers/promises";
import { execute } from "./workspace.mjs";

const fields = [
  "brand",
  "category",
  "task",
  "buyer",
  "constraint",
  "market",
  "description",
  "aliases",
  "competitors",
];
const profile = [...fields, "profile"];
const flags = {
  campaigns: [],
  brief: ["at"],
  "paste-pack": ["provider"],
  "import-answers": ["key", "file"],
  studio: [],
  watch: ["once"],
  audit: [...profile, "snapshot", "at", "scan", "offline"],
  landscape: [...fields, "include-branded"],
  plan: [...profile, "from", "regenerate", "include-branded"],
  workspace: ["at"],
  scan: [],
  measure: ["key", "providers", "dry-run", "wait", "resume", "retry-of"],
  evidence: ["id", "at"],
  review: ["id", "at", "verdict", "recommended", "notes", "clear"],
  competitors: ["at"],
  opportunities: ["at"],
  fixes: ["at", "draft", "rank", "write"],
  compare: ["since", "at"],
  experiment: ["change", "control", "url", "at"],
  monitor: ["weekly", "stop", "confirm", "providers"],
};
const booleans = new Set([
  "include-branded",
  "once",
  "clear",
  "offline",
  "draft",
  "scan",
  "resume",
  "dry-run",
  "weekly",
  "confirm",
  "stop",
  "write",
  "regenerate",
]);
function parse([command, ...args], cwd) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: Object.fromEntries(
      flags[command].map((key) => [
        key,
        { type: booleans.has(key) ? "boolean" : "string" },
      ])
    ),
  });
  const [domain] = positionals;
  if (
    positionals.length !==
    (["campaigns", "watch", "studio"].includes(command) ? 0 : 1)
  )
    throw new Error("Check command arguments. Run openpeec help.");
  const o = { domain, ...values };
  if (command === "import-answers") {
    if (!o.file || !o.key)
      throw new Error("Choose --file FILE and --key LABEL.");
    const data = JSON.parse(
      readFileSync(resolve(cwd, o.file), "utf8").replace(/^\uFEFF/, "")
    );
    o.file = data.command === "paste-pack" ? data.data : data;
  }
  if (o.offline && o.scan)
    throw new Error("Choose either offline mode or a public site scan.");
  for (const k of [
    "aliases",
    "competitors",
    "recommended",
    "control",
    "providers",
  ])
    if (o[k] !== undefined)
      o[k] = o[k]
        .split(",")
        .map((x) => x.trim())
        .filter(Boolean);
  if (o.profile) {
    const saved = JSON.parse(
      readFileSync(resolve(cwd, o.profile), "utf8").replace(/^\uFEFF/, "")
    );
    o.profile = saved?.command === "landscape" && saved.ok ? saved.data : saved;
    if (
      !o.profile ||
      typeof o.profile !== "object" ||
      Array.isArray(o.profile) ||
      "command" in o.profile
    )
      throw new Error(
        "Supply a profile object or a successful landscape export."
      );
  }
  if (o.from && (o.regenerate || o["include-branded"] || o.profile))
    throw new Error(
      "Choose either --from for a matched follow-up or a new plan."
    );
  if (o["include-branded"]) {
    if (o.profile?.questions)
      throw new Error("Use --include-branded when generating new questions.");
    o.profile ??= {};
    o.profile.includeBranded = true;
  }
  for (const k of fields)
    if (o[k] !== undefined) {
      o.profile ??= {};
      o.profile[k] = o[k];
      delete o[k];
    }
  if (command === "measure") {
    o.retryOf = values["retry-of"];
    o.dryRun = values["dry-run"] ?? false;
    if (o.dryRun === !!o.key || (o.resume && o.dryRun))
      throw new Error("Use --dry-run or a stable --key.");
    if (o.wait !== undefined) o.wait = Number(o.wait);
  }
  if (
    o.rank !== undefined &&
    (!Number.isInteger((o.rank = Number(o.rank))) || o.rank < 1)
  )
    throw new Error("Use a positive rank.");
  if (o.write && (!o.rank || !o.draft))
    throw new Error("Choose one --rank and --draft before using --write.");
  return o;
}

async function cycle() {
  const results = [];
  for (const domain of (await execute("campaigns")).products) {
    try {
      const result = await execute("tick", { domain });
      if (result) results.push({ domain, ...result });
    } catch (error) {
      results.push({ domain, error: error.message });
    }
  }
  return results;
}
export async function growthCli(argv, cwd, base) {
  const command = argv[0];
  try {
    const o = parse(argv, cwd);
    if (command === "studio") {
      const { createServer } = await import("vite");
      const server = await createServer({
        server: { host: "127.0.0.1", strictPort: true, open: false },
      });
      await server.listen();
      console.log(server.resolvedUrls.local[0] + "?page=growth");
      return;
    }
    if (command === "watch" && !o.once) {
      for (;;) {
        const results = await cycle();
        if (results.length)
          console.log(JSON.stringify({ version: 1, command, data: results }));
        await delay(60000);
      }
    }
    const data =
      command === "watch" ? await cycle() : await execute(command, o, base);
    const code =
      data.status === "pending" && o.wait
        ? 3
        : ["unavailable", "partial"].includes(data.status) ||
            (command === "watch" &&
              data.some(
                (d) => d.error || ["unavailable", "partial"].includes(d.status)
              ))
          ? 4
          : 0;
    return { code, body: { version: 1, command, ok: code === 0, data } };
  } catch (error) {
    return {
      code: 2,
      body: {
        version: 1,
        command,
        ok: false,
        error: { code: "GROWTH_ERROR", message: error.message },
      },
    };
  }
}
