import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

// Local browser UI only. Never accept a file path or a raw CLI command.
const actions = new Set([
  "brief",
  "campaigns",
  "workspace",
  "audit",
  "plan",
  "landscape",
  "scan",
  "measure",
  "review",
  "competitors",
  "opportunities",
  "fixes",
  "experiment",
  "compare",
  "monitor",
  "evidence",
  "paste-pack",
  "import-answers",
]);
export function allowed(req) {
  const { origin, host } = req.headers;
  return (
    req.method === "POST" &&
    ["127.0.0.1", "::1", "::ffff:127.0.0.1"].includes(
      req.socket.remoteAddress
    ) &&
    /^(?:localhost|127\.0\.0\.1|\[::1\]):\d+$/.test(host) &&
    origin === "http://" + host &&
    req.headers["x-openpeec"] === "growth" &&
    req.headers["content-type"] === "application/json"
  );
}

export async function growthMiddleware(req, res) {
  res.setHeader("Content-Type", "application/json");
  res.setHeader("Cache-Control", "no-store");
  if (!allowed(req)) {
    res.statusCode = 403;
    res.end(
      JSON.stringify({
        error: "Use the local OpenPeec workspace on localhost.",
      })
    );
    return;
  }
  try {
    let raw = "";
    req.setEncoding("utf8");
    for await (const chunk of req) {
      raw += chunk;
      if (raw.length > 4000000) throw new Error("Request too large.");
    }
    const { command, options = {} } = JSON.parse(raw);
    if (!actions.has(command) || !options || typeof options !== "object")
      throw new Error("Unsupported action.");
    if (
      command === "measure" &&
      !options.dryRun &&
      !options.resume &&
      (!options.key || options.confirm !== true || !options.selection)
    )
      throw new Error("Confirm the provider selection first.");
    if (
      command === "monitor" &&
      options.confirm &&
      !options.stop &&
      !options.selection
    )
      throw new Error("Preview this plan before confirming a schedule.");
    if (command === "fixes" && options.write && !options.confirm)
      throw new Error("Confirm the drafting request first.");
    const { execute } = await import(
      pathToFileURL(resolve("scripts/growth/workspace.mjs")).href
    );
    res.end(JSON.stringify({ data: await execute(command, options) }));
  } catch (e) {
    res.statusCode = 400;
    res.end(JSON.stringify({ error: e.message }));
  }
}
