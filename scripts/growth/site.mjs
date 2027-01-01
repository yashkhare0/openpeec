import { createCrawler } from "./site-crawl.mjs";
import { localLink, publicSite } from "./site-http.mjs";

const pricing = /\/(?:pricing|plans|prices)(?:\/|$)/i;
const docs =
  /\/(?:docs?|documentation|developers?|quickstart|api-reference)(?:\/|$)/i;
const product =
  /\/(?:products?|features?|integrations?|compare|alternatives?|about|solutions?|guides?|blog)(?:\/|$)/i;

function strings(items) {
  return [
    ...new Set(
      items
        .flat()
        .filter((v) => typeof v === "string" && v.trim())
        .map((v) => v.replace(/\s+/g, " ").trim().slice(0, 200))
    ),
  ].slice(0, 12);
}

function schemas(document) {
  const entries = [];
  let invalid = 0;
  for (const tag of document.querySelectorAll(
    'script[type="application/ld+json" i]'
  )) {
    try {
      const data = JSON.parse(tag.textContent);
      for (const point of [data].flat()) {
        entries.push(point);
        if (Array.isArray(point?.["@graph"])) {
          for (const node of point["@graph"]) entries.push(node);
        }
      }
    } catch {
      invalid++;
    }
  }
  return {
    schemaTypes: strings(entries.map((node) => node?.["@type"])),
    schemaNames: strings(entries.map((node) => node?.name)),
    categories: strings(
      entries.map((node) => node?.applicationCategory ?? node?.category)
    ),
    invalidSchemaCount: invalid,
  };
}

function inspect(document, { url, headers }) {
  const data = schemas(document);
  const title =
    strings([document.querySelector("title")?.textContent])[0] ?? "";
  const description =
    strings([
      document
        .querySelector('meta[name="description" i]')
        ?.getAttribute("content"),
    ])[0] ?? "";
  const canonical = document
    .querySelector('link[rel~="canonical" i]')
    ?.getAttribute("href");
  const robots = [
    ...document.querySelectorAll(
      'meta[name="robots" i],meta[name="googlebot" i]'
    ),
  ].map((tag) => tag.getAttribute("content"));
  const script = !!document.querySelector(
    "script:not([type='application/ld+json' i])"
  );
  for (const el of document.querySelectorAll(
    "script,style,noscript,svg,template,title,[hidden]"
  ))
    el.remove();
  const text = document.textContent.replace(/\s+/g, " ").trim();
  return {
    title,
    description,
    canonical: localLink(canonical, url)?.href ?? null,
    noindex: /\b(noindex|none)\b/i.test(
      [headers["x-robots-tag"], ...robots].join(" ")
    ),
    headings: strings(
      [...document.querySelectorAll("h1,h2")].map((el) => el.textContent)
    ),
    wordCount: text.split(/\s+/).filter(Boolean).length,
    possibleJsShell: script && text.length < 120,
    priceVisible: /(?:[$£€¥₹]\s*\d|\d\s*(?:USD|EUR|GBP)\b|\bfree\b)/i.test(
      text
    ),
    hasExample: !!document.querySelector("pre,code"),
    ...data,
  };
}

function pageFindings(page, home) {
  const issues = [];
  function add(code, priority, title, detail, fix) {
    issues.push({ code, priority, title, detail, fix, url: page.url });
  }
  if (page.error) {
    add(
      "unavailable",
      home ? "high" : "medium",
      "Page could not be inspected",
      page.error,
      "Verify the URL, crawler policy and response before drawing conclusions about its content."
    );
    return issues;
  }
  if (page.noindex)
    add(
      "noindex",
      "high",
      "Indexing restriction detected",
      "HTML or HTTP headers include noindex or none.",
      "Check whether this page should appear in search and review the directive if it should."
    );
  if (page.possibleJsShell)
    add(
      "js-shell",
      "high",
      "Little content before JavaScript runs",
      "The response contains scripts and under 120 characters of readable text.",
      "Render the core product description and evidence in the initial HTML."
    );
  if (!page.title)
    add(
      "title",
      "medium",
      "Missing page title",
      "No nonempty title element found.",
      "Give the page a specific title describing the product and buyer task."
    );
  if (!page.canonical)
    add(
      "canonical",
      "low",
      "No usable canonical link",
      "No same-site canonical URL without query parameters found in HTML.",
      "Confirm which URL should represent this content and declare that URL as canonical."
    );
  if (page.invalidSchemaCount)
    add(
      "invalid-schema",
      "medium",
      "Unreadable structured data",
      page.invalidSchemaCount + " JSON-LD blocks did not parse.",
      "Validate the JSON-LD against the visible page and fix the syntax."
    );
  else if (home && !page.schemaTypes.length)
    add(
      "schema",
      "low",
      "No typed JSON-LD detected",
      "No top-level or graph @type found on the homepage.",
      "Consider structured data that matches the public organization or product details."
    );
  const path = new URL(page.url).pathname;
  if (pricing.test(path) && !page.priceVisible)
    add(
      "pricing",
      "medium",
      "Verify plan details in HTML",
      "No common currency amount or free plan label detected.",
      "If pricing is public, show the amount, unit and billing period as text."
    );
  if (docs.test(path) && !page.hasExample)
    add(
      "docs",
      "low",
      "Check the developer quickstart",
      "No pre or code elements in the sampled documentation.",
      "Verify that a new agent can find and reproduce the first working example from this page."
    );
  return issues;
}

function sitemapLinks(body) {
  return [...body.matchAll(/<loc>\s*([^<\s]{1,2048})\s*<\/loc>/gi)]
    .slice(0, 500)
    .map((m) => m[1].trim());
}

async function sampleSitemap(read, target) {
  const result = await read(target);
  const locations = sitemapLinks(result.body ?? "");
  const sitemap = {
    url: result.url.href,
    status: result.status,
    error: result.error,
    locations: locations.length,
  };
  if (!/<sitemapindex\b/i.test(result.body)) return { sitemap, locations };
  // Check one listed map without recursively crawling an entire site.
  const child = locations
    .map((value) => localLink(value, result.url))
    .find(Boolean);
  if (!child) return { sitemap, locations: [] };
  const nested = await read(child);
  const urls = sitemapLinks(nested.body ?? "");
  sitemap.sample = {
    url: nested.url.href,
    status: nested.status,
    error: nested.error,
    locations: urls.length,
  };
  return { sitemap, locations: urls };
}

function sampleLinks(values, base) {
  const links = { pricing: [], docs: [], product: [] };
  const seen = new Set([base.href]);
  for (const value of values) {
    const url = localLink(value, base);
    if (
      !url ||
      seen.has(url.href) ||
      !/^[a-z0-9._~\/-]+$/i.test(url.pathname) ||
      /\/(?:api|admin|logout|delete|unsubscribe|auth|account|private)(?:\/|$)/i.test(
        url.pathname
      )
    )
      continue;
    seen.add(url.href);
    const kind = pricing.test(url.pathname)
      ? "pricing"
      : docs.test(url.pathname)
        ? "docs"
        : product.test(url.pathname)
          ? "product"
          : null;
    if (kind && links[kind].length < 10) links[kind].push(url.href);
  }
  return links;
}

function pageData(result, JSDOM) {
  const page = { url: result.url.href, status: result.status };
  if (result.error || result.status !== 200)
    return {
      page: { ...page, error: result.error ?? "HTTP " + result.status },
    };
  if (
    !/^(?:text\/html|application\/xhtml\+xml)\b/i.test(
      result.headers["content-type"] ?? ""
    )
  ) {
    return { page: { ...page, error: "Expected an HTML response." } };
  }
  try {
    // A detached fragment cannot execute scripts or load subresources.
    const document = JSDOM.fragment(result.body);
    return {
      page: { ...page, ...inspect(document, result) },
      anchors: [...document.querySelectorAll("a[href]")]
        .slice(0, 500)
        .map((a) => a.getAttribute("href")),
    };
  } catch {
    return {
      page: {
        ...page,
        error: "HTML parsing failed. Check dependencies and page markup.",
      },
    };
  }
}

export async function scanSite(
  domain,
  { maxPages = 6, timeoutMs = 8000 } = {}
) {
  const start = publicSite(domain);
  if (
    !Number.isInteger(maxPages) ||
    maxPages < 1 ||
    maxPages > 20 ||
    !Number.isInteger(timeoutMs) ||
    timeoutMs < 1 ||
    timeoutMs > 30000
  )
    throw new Error("Use 1–20 pages and a timeout of 1–30000 ms.");
  // Loading the parser on a cold machine must not consume the crawl deadline.
  const { JSDOM } = await import("jsdom");
  const { read, policy, robots } = createCrawler(timeoutMs);
  const home = await read(start);
  const { page, anchors = [] } = pageData(home, JSDOM);
  const pages = [page];
  const rules = await policy(home.url);
  const target =
    localLink(rules.sitemap, home.url) ?? new URL("/sitemap.xml", home.url);
  const { sitemap, locations } = await sampleSitemap(read, target);
  const links = sampleLinks([...anchors, ...locations], home.url);
  const targets = new Set(
    [
      links.pricing[0],
      links.docs[0],
      ...links.product,
      ...links.docs,
      ...links.pricing,
    ].filter(Boolean)
  );
  for (const href of targets) {
    if (pages.length >= maxPages) break;
    const next = pageData(await read(new URL(href)), JSDOM);
    if (!pages.some((p) => p.url === next.page.url)) pages.push(next.page);
  }
  const findings = pages.flatMap((p, i) => pageFindings(p, i === 0));
  const checkedMap = sitemap.sample ?? sitemap;
  if (rules.usable && !locations.length)
    findings.push({
      code: "sitemap",
      priority: "low",
      title: "Verify the sitemap",
      url: checkedMap.url,
      detail:
        checkedMap.error ??
        "HTTP " + checkedMap.status + " with no usable page locations.",
      fix: "Verify that a public XML sitemap lists the canonical pages you want discovered.",
    });
  for (const rule of robots) {
    if (!rule.usable || rule.blocked.length)
      findings.push({
        code: "robots",
        priority: "high",
        title: rule.usable
          ? "Homepage access restricted"
          : "Crawler policy unavailable",
        url: rule.url,
        detail: rule.usable
          ? "Disallowed on / for " + rule.blocked.join(", ")
          : (rule.error ?? "HTTP " + rule.status + " without usable rules."),
        fix: "Check these directives against the intended search access policy. Keep deliberate restrictions in place.",
      });
  }
  return {
    domain: start.hostname,
    scannedAt: new Date().toISOString(),
    pages,
    links,
    robots,
    sitemap,
    findings,
  };
}
