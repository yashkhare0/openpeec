import { localLink, requestPage } from "./site-http.mjs";

const redirects = [301, 302, 303, 307, 308];
const bots = [
  "OpenPeec",
  "Googlebot",
  "OAI-SearchBot",
  "PerplexityBot",
  "Claude-SearchBot",
];

function parseRobots(body) {
  const groups = [];
  let group;
  let sitemap;
  for (const raw of body.split(/\r?\n/)) {
    const line = raw.split("#", 1)[0];
    const colon = line.indexOf(":");
    if (colon < 0) continue;
    const key = line.slice(0, colon).trim().toLowerCase();
    const value = line.slice(colon + 1).trim();
    if (key === "user-agent") {
      if (!group || group.rules.length) {
        group = { agents: [], rules: [] };
        groups.push(group);
      }
      group.agents.push(value.toLowerCase());
    } else if (group && (key === "allow" || key === "disallow")) {
      group.rules.push({ value, allow: key === "allow" });
    } else if (key === "sitemap" && value) sitemap ??= value;
  }
  return { groups, sitemap };
}

// Match literal segments in order. Never compile an untrusted robots rule as a regex.
function matches(pattern, path) {
  const exact = pattern.endsWith("$");
  const parts = (exact ? pattern.slice(0, -1) : pattern).split("*");
  const first = parts.shift();
  if (!path.startsWith(first)) return false;
  if (!parts.length) return !exact || path === first;
  const last = exact ? parts.pop() : "";
  let cursor = first.length;
  for (const part of parts) {
    const index = path.indexOf(part, cursor);
    if (index === -1) return false;
    cursor = index + part.length;
  }
  return path.endsWith(last) && cursor <= path.length - last.length;
}

function allowed(groups, agent, path) {
  const explicit = groups.some((group) =>
    group.agents.includes(agent.toLowerCase())
  );
  let best;
  for (const group of groups) {
    if (!group.agents.includes(explicit ? agent.toLowerCase() : "*")) continue;
    for (const rule of group.rules) {
      if (!rule.value || !matches(rule.value, path)) continue;
      if (
        !best ||
        rule.value.length > best.value.length ||
        (rule.value.length === best.value.length && rule.allow)
      )
        best = rule;
    }
  }
  return best?.allow ?? true;
}

export function createCrawler(timeoutMs) {
  const cache = new Map();
  const robots = [];
  const deadline = AbortSignal.timeout(30000);
  let budget = 24;

  async function policy(url) {
    if (cache.has(url.origin)) return cache.get(url.origin);
    const target = new URL("/robots.txt", url);
    const result = await read(target, true);
    const missing = [404, 410, 204].includes(result.status);
    const usable =
      missing || (result.status === 200 && !/<html\b/i.test(result.body));
    const { groups, sitemap } = parseRobots(
      usable && !missing ? result.body : ""
    );
    const blocked = usable
      ? bots.filter((bot) => !allowed(groups, bot, "/"))
      : [];
    robots.push({
      url: target.href,
      status: result.status,
      blocked,
      usable,
      error: result.error,
    });
    const rules = { groups, sitemap, usable };
    cache.set(url.origin, rules);
    return rules;
  }

  async function read(start, readingRobots = false) {
    let url = start;
    let status = null;
    try {
      for (let hop = 0; hop <= 3; hop++) {
        status = null;
        if (!readingRobots) {
          const rules = await policy(url);
          if (!rules.usable)
            throw new Error("Cannot verify robots.txt access.");
          if (!allowed(rules.groups, "OpenPeec", url.pathname))
            throw new Error("OpenPeec is disallowed by robots.txt.");
        }
        if (--budget < 0 || deadline.aborted)
          throw new Error("Audit budget reached.");
        const signal = AbortSignal.any([
          deadline,
          AbortSignal.timeout(timeoutMs),
        ]);
        const result = await requestPage(url, signal);
        status = result.status;
        if (!redirects.includes(status)) return { ...result, url };
        const next = localLink(result.headers.location, url);
        if (!next)
          throw new Error("Redirect outside the audited site or unsafe URL.");
        if (hop === 3) throw new Error("Redirect limit reached.");
        url = next;
      }
    } catch (error) {
      return { url, status, error: signalMessage(error) };
    }
  }

  return { read, policy, robots };
}

function signalMessage(error) {
  if (error.name === "AbortError") return "Request timed out.";
  if (error.code) return "Request failed (" + error.code + ").";
  return error.message.slice(0, 160);
}
