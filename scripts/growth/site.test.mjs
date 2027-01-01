import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Readable } from "node:stream";
import { lookup } from "node:dns";
import https from "node:https";
// Load the parser before timing individual mocked crawls.
import "jsdom";
import { scanSite } from "./site.mjs";
import { publicLookup } from "./site-http.mjs";

vi.mock("node:dns", () => ({ lookup: vi.fn() }));

const origin = "https://audit.example";
let requests;
let fixtures;

function response(body, headers = {}, status = 200) {
  return Object.assign(Readable.from([Buffer.from(body)]), {
    statusCode: status,
    headers: { "content-type": "text/html", ...headers },
  });
}

beforeEach(() => {
  requests = [];
  fixtures = new Map([
    ["/robots.txt", response("", {}, 404)],
    [
      "/sitemap.xml",
      response(
        "<urlset><url><loc>" + origin + "/features</loc></url></urlset>"
      ),
    ],
    ["/", response("<title>Product</title>")],
  ]);
  vi.spyOn(https, "get").mockImplementation((url, options, done) => {
    requests.push(url.href);
    expect(options).toMatchObject({
      agent: false,
      autoSelectFamily: false,
      lookup: publicLookup,
    });
    expect(options.signal).toBeInstanceOf(AbortSignal);
    const result = fixtures.get(url.pathname);
    if (result instanceof Error) throw result;
    done(result ?? response("", {}, 404));
    return new Readable();
  });
});

afterEach(() => vi.restoreAllMocks());

describe("site origin boundary", () => {
  it.each([
    "file:///etc/hosts",
    "//localhost",
    "127.1",
    "0x7f000001",
    "http://[::1]",
    "https://user:pass@what.example",
    "host.example:8080",
    "host.local",
    "foo.internal",
  ])("rejects %s before starting a request", async (domain) => {
    await expect(scanSite(domain)).rejects.toThrow();
    expect(requests).toEqual([]);
  });

  it.each([
    "127.0.0.1",
    "10.1.1.1",
    "169.254.169.254",
    "100.64.1.1",
    "::1",
    "fc00::1",
    "fe80::1",
    "::ffff:7f00:1",
    "2002::1",
  ])("rejects mixed DNS answers including %s", (address) => {
    lookup.mockImplementationOnce((_, options, done) => {
      expect(options.all).toBe(true);
      done(null, [
        { family: 4, address: "8.8.8.8" },
        { family: address.includes(":") ? 6 : 4, address },
      ]);
    });
    const callback = vi.fn();
    publicLookup("audit.example", {}, callback);
    expect(callback).toHaveBeenCalledWith(expect.any(Error));
  });

  it("pins a checked endpoint at connect time", () => {
    lookup.mockImplementationOnce((_, options, done) =>
      done(null, [{ family: 4, address: "8.8.8.8" }])
    );
    const callback = vi.fn();
    publicLookup("audit.example", {}, callback);
    expect(callback).toHaveBeenCalledWith(null, "8.8.8.8", 4);
  });

  it.each([
    "https://other.example/",
    "http://audit.example/",
    "https://127.0.0.1/",
    "/private?token=secret",
  ])("stops before an unsafe redirect to %s", async (location) => {
    fixtures.set("/", response("", { location }, 302));
    const report = await scanSite(origin, { maxPages: 1 });
    expect(report.pages[0].error).toMatch(/Redirect/);
    expect(requests).toEqual([
      origin + "/robots.txt",
      origin + "/",
      origin + "/sitemap.xml",
    ]);
  });
});

it("summarizes schema and prioritizes linked buyer pages without following untrusted resources", async () => {
  fixtures.set(
    "/",
    response(`
    <title>Example</title><link rel="canonical" href="/">
    <meta name="description" content="A tool">
    <script type="application/ld+json">{"@graph":[{"@type":"SoftwareApplication","name":"Example","applicationCategory":"Business"}]}</script>
    <script>throw new Error('inert')</script>
    <img src="https://other.example/logo.svg">
    <h1>Widget</h1>
    <a href="/docs#quickstart">Docs</a><a href="/pricing">Plans</a>
    <a href="//other.example/docs">Other docs</a>
    <a href="/docs?token=secret">Other</a>
  `)
  );
  fixtures.set("/docs", response("<title>Docs</title><code>install</code>"));
  fixtures.set(
    "/pricing",
    response("<title>Plans</title>Contact sales.", {
      "x-robots-tag": "noindex",
    })
  );
  const report = await scanSite("audit.example", { maxPages: 3 });
  expect(report.pages).toHaveLength(3);
  expect(report.pages[0]).toMatchObject({
    schemaNames: ["Example"],
    schemaTypes: ["SoftwareApplication"],
    categories: ["Business"],
    title: "Example",
    headings: ["Widget"],
    canonical: origin + "/",
    description: "A tool",
    possibleJsShell: true,
  });
  expect(report.links).toEqual({
    pricing: [origin + "/pricing"],
    docs: [origin + "/docs"],
    product: [origin + "/features"],
  });
  expect(requests).toEqual(
    ["/robots.txt", "/", "/sitemap.xml", "/pricing", "/docs"].map(
      (path) => origin + path
    )
  );
  expect(report.findings.map((f) => f.code)).toEqual(
    expect.arrayContaining(["pricing", "js-shell", "noindex"])
  );
  expect(report.findings.map((f) => f.code)).not.toContain("docs");
  expect(JSON.stringify(report)).not.toContain("secret");
}, 20000);

it("checks robots for each new target including redirects and respects more specific allow rules", async () => {
  fixtures.set(
    "/robots.txt",
    response(`User-agent: *
Disallow: /docs/*
Allow: /docs/start$
User-agent: OAI-SearchBot
Disallow: /
Sitemap: /custom.xml`)
  );
  fixtures.set("/", response('<a href="/docs/start">Docs</a>'));
  fixtures.set(
    "/custom.xml",
    response(
      "<urlset><url><loc>" + origin + "/docs/hidden</loc></url></urlset>"
    )
  );
  fixtures.set(
    "/docs/start",
    response("", { location: "/docs/restricted" }, 301)
  );
  const report = await scanSite(origin);
  expect(requests).toEqual(
    ["/robots.txt", "/", "/custom.xml", "/docs/start"].map(
      (path) => origin + path
    )
  );
  expect(report.robots[0].blocked).toEqual(["OAI-SearchBot"]);
  expect(report.pages.slice(1).map((p) => p.error)).toEqual([
    "OpenPeec is disallowed by robots.txt.",
    "OpenPeec is disallowed by robots.txt.",
  ]);
});

it("reports inaccessible robots without requesting any pages", async () => {
  fixtures.set("/robots.txt", response("", {}, 503));
  const report = await scanSite(origin);
  expect(requests).toEqual([origin + "/robots.txt"]);
  expect(report.pages[0]).toMatchObject({
    status: null,
    error: "Cannot verify robots.txt access.",
  });
  expect(report.findings.map((f) => f.code)).toEqual(["unavailable", "robots"]);
});

it("samples one same-site child map and flags malformed schema without persisting raw content", async () => {
  fixtures.set(
    "/sitemap.xml",
    response(`<sitemapindex>
   <sitemap><loc>https://unrelated.example/s.xml</loc></sitemap>
   <sitemap><loc>${origin}/one.xml</loc></sitemap>
   <sitemap><loc>${origin}/two.xml</loc></sitemap>
  </sitemapindex>`)
  );
  fixtures.set(
    "/one.xml",
    response("<urlset><url><loc>" + origin + "/features</loc></url></urlset>")
  );
  fixtures.set(
    "/features",
    response(
      '<meta name="robots" content="none"><script type="application/ld+json">broken-json</script>'
    )
  );
  const report = await scanSite(origin);
  expect(requests).toEqual(
    ["/robots.txt", "/", "/sitemap.xml", "/one.xml", "/features"].map(
      (path) => origin + path
    )
  );
  expect(report.sitemap.sample.locations).toBe(1);
  expect(report.findings.map((f) => f.code)).toEqual(
    expect.arrayContaining(["noindex", "invalid-schema"])
  );
  expect(JSON.stringify(report)).not.toContain("broken-json");
});

it("keeps timeout, oversized and missing pages distinct from content issues", async () => {
  fixtures.set(
    "/",
    response('<a href="/docs">Docs</a><a href="/pricing">Pricing</a>')
  );
  fixtures.set("/docs", response("x".repeat(1024 * 1024 + 1)));
  fixtures.set("/pricing", new DOMException("Aborted", "AbortError"));
  const report = await scanSite(origin);
  expect(report.pages.slice(1).map((p) => p.error)).toEqual([
    "Request timed out.",
    "Response exceeds the 1 MiB audit limit.",
    "HTTP 404",
  ]);
  expect(report.findings.filter((f) => f.code === "unavailable")).toHaveLength(
    3
  );
});
