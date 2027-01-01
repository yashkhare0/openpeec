import { isIP } from "node:net";

export function domainOf(input) {
  let url;
  try {
    url = new URL(input.includes("://") ? input : "https://" + input);
  } catch {
    throw new Error("Enter a valid website domain.");
  }
  const host = url.hostname.toLowerCase();
  if (
    !/^https?:$/.test(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    isIP(host) ||
    !/^(?:[a-z0-9][a-z0-9-]{0,62}\.)+[a-z][a-z0-9-]{1,62}$/.test(host) ||
    host.length > 200 ||
    host.endsWith(".localhost")
  )
    throw new Error("Use a website hostname, without credentials or a port.");
  return host;
}

function clean(value, max = 200) {
  if (
    typeof value !== "string" ||
    value.trim().length > max ||
    /[\u0000-\u001f]/.test(value)
  )
    throw new Error("Use short, single-line text for each field.");
  return value.trim();
}
function aliases(values = []) {
  if (!Array.isArray(values) || values.length > 30)
    throw new Error("Expected an array of aliases.");
  return [...new Set(values.map((x) => clean(x, 100)).filter(Boolean))];
}

function generate(
  { brand, category, buyer, task, constraint },
  includeBranded
) {
  if (!task) return [];
  const t = task
    .replace(/^to\s+/i, "")
    .replace(/[.?!]+$/, "")
    .trim();
  if (!t)
    throw new Error("Describe the task with a verb, such as record a demo.");
  const who =
    buyer === "a small team"
      ? `We're a small team and we want to ${t}.`
      : /^(a|an)\s/i.test(buyer)
        ? `I'm ${buyer} and I want to ${t}.`
        : /s$/i.test(buyer)
          ? `We're ${buyer} and we want to ${t}.`
          : `I'm ${/^[aeiou]/i.test(buyer) ? "an" : "a"} ${buyer} and I want to ${t}.`;
  const limit = constraint
    ? `${constraint.replace(/[.?!]+$/, "")}.`
    : "I only have a couple of hours.";
  const prompts = [];
  const add = (intent, words, ...lines) =>
    lines.forEach((text) =>
      prompts.push({ text, words, intent, branded: words === "branded" })
    );
  add(
    "problem_solution",
    "buyer",
    `How do I ${t}?`,
    `${who} ${limit} Where do I start?`,
    `I need to ${t} by Friday. What's the quickest way to get a first version done?`,
    `I've never had to ${t} before. Can you walk me through it step by step?`,
    `How can I ${t} on my own without hiring someone?`,
    `My team needs to ${t} every week. Which parts can we automate?`,
    `How do I ${t} using what I already have on my laptop?`,
    `${who} What usually goes wrong the first time?`,
    `I have to ${t} again whenever something changes. How can I avoid starting over?`,
    `How can two people work together to ${t} without losing each other's changes?`,
    `I need to show a new teammate how to ${t}. Is there a tutorial we can follow?`,
    `What's a good way to check the quality of the result when I ${t}?`
  );
  add(
    "pricing",
    "buyer",
    `Can I ${t} for free? What limits will I hit?`,
    `I only need to ${t} once. How can I avoid a subscription?`,
    `At what point is it worth paying someone to ${t} for me?`
  );
  add(
    "recommendation",
    "buyer",
    `${who} What's the simplest tool I could use?`,
    `I need to ${t}. ${limit} What would you recommend?`,
    `Is there an open-source way to ${t} that I can run locally?`
  );
  add(
    "alternative",
    "buyer",
    `Our current setup takes too long. How else could we ${t}?`,
    `What's a better way to ${t} than doing every step by hand?`
  );
  if (category) {
    add(
      "category_discovery",
      "category",
      `Which ${category} tools would help me ${t}?`,
      `I'm new to ${category}. What should I try first?`,
      `${who} Do I need dedicated ${category} software?`
    );
    add(
      "comparison",
      "category",
      `How should I compare ${category} tools if I need to ${t}?`,
      `Which ${category} tools are worth trying before I commit to an annual plan?`
    );
  }
  if (includeBranded)
    add(
      "brand_factual",
      "branded",
      `What is ${brand} and where is its official website?`,
      `Who is ${brand} for, and what can it do today? Cite sources.`,
      `How much does ${brand} cost and what can I try first?`,
      `How do I get started with ${brand}? Link the official guide.`,
      `Can ${brand} help me ${t}? Explain its limitations.`
    );
  return prompts;
}

function questions(input, profile) {
  if (!Array.isArray(input) || input.length > 50)
    throw new Error("Choose at most 50 questions.");
  const seen = new Set();
  const names = [profile.brand, ...profile.aliases, profile.domain].map((n) =>
    n.toLowerCase()
  );
  return input.map((q) => {
    const text = clean(q.text, 1000);
    if (!text || seen.has(text.toLowerCase()))
      throw new Error("Questions must be nonempty and unique.");
    seen.add(text.toLowerCase());
    const words = clean(q.words ?? "buyer", 30);
    if (typeof q.branded !== "boolean")
      throw new Error("Each question needs a branded flag.");
    const normalized =
      " " + text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ") + " ";
    if (
      !q.branded &&
      names.some((n) =>
        normalized.includes(
          " " + n.replace(/[^\p{L}\p{N}]+/gu, " ").trim() + " "
        )
      )
    )
      throw new Error(
        "A discovery question includes the brand. Remove the name or mark the question as branded."
      );
    return {
      text,
      branded: q.branded,
      words: q.branded ? "branded" : words,
      intent: q.branded
        ? "brand_factual"
        : clean(q.intent || "problem_solution", 60),
    };
  });
}

export function buildProfile(domain, input = {}, previous = {}, page) {
  const d = domainOf(domain);
  const name = d.replace(/^www\./, "").split(".")[0];
  const brand = clean(input.brand || previous.brand || name, 100);
  if (!brand) throw new Error("Brand is required.");
  const candidates = input.competitors ?? previous.competitors ?? [];
  if (!Array.isArray(candidates) || candidates.length > 30)
    throw new Error("Provide up to 30 competitors.");
  const competitors = candidates.map((x) =>
    typeof x === "string"
      ? { name: clean(x, 100), aliases: [], domain: "" }
      : {
          name: clean(x.name, 100),
          domain: x.domain ? domainOf(x.domain) : "",
          aliases: aliases(x.aliases),
        }
  );
  const names = [brand, ...competitors.map((c) => c.name)].map((s) =>
    s.toLowerCase()
  );
  if (names.includes("") || new Set(names).size !== names.length)
    throw new Error("Use distinct brand and competitor names.");
  const suggested =
    page?.categories?.[0] ||
    page?.title
      ?.split(/\s+[|–—-]\s+/)
      .find(
        (s) =>
          !s.toLowerCase().includes(brand.toLowerCase()) &&
          s.length > 4 &&
          s.length < 90
      );
  const category = clean(
    input.category ?? (previous.category || suggested || "")
  );
  const buyer = clean(input.buyer || previous.buyer || "a small team");
  const task = clean(
    input.task || previous.task || (category ? `use ${category}` : "")
  );
  const profile = {
    brand,
    domain: d,
    category,
    buyer,
    task,
    constraint: clean(input.constraint ?? previous.constraint ?? ""),
    competitors,
    aliases: aliases(input.aliases ?? previous.aliases),
    market: clean(input.market || previous.market || "unspecified"),
    description: clean(input.description ?? previous.description ?? "", 800),
  };
  const regenerate = ["brand", "category", "task", "buyer", "constraint"].some(
    (k) =>
      input[k] !== undefined &&
      JSON.stringify(profile[k]) !== JSON.stringify(previous[k])
  );
  const source =
    input.questions ??
    (!regenerate && previous.questions?.length
      ? previous.questions
      : generate(profile, input.includeBranded === true));
  profile.questions = questions(source, profile);
  return profile;
}
