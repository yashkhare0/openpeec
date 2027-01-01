import { createServer } from "node:http";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readProxyUrls, selectProxy } from "./proxy.mjs";
import { runMonitor } from "./run-monitor.mjs";

const servers = [];
const target = "https://provider.invalid/search?q=private";

async function endpoint(status) {
  const server = createServer();
  const requests = [];
  server.on("connect", (req, socket) => {
    requests.push({
      target: req.url,
      auth: req.headers["proxy-authorization"],
    });
    socket.end(`HTTP/1.1 ${status} Test\r\n\r\n`);
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  return { url: `http://127.0.0.1:${server.address().port}`, requests };
}

afterEach(() => {
  for (const server of servers.splice(0)) server.close();
  vi.unstubAllEnvs();
});

describe("browser proxy routing", () => {
  it("uses a backup only on transport failure and retries the primary after cooldown", async () => {
    const primary = await endpoint(503);
    const backup = await endpoint(200);
    const warnings = [];
    const urls = [primary.url, backup.url.replace("://", "://user:p%40ss@")];
    vi.stubEnv("OPENPEEC_PROXY_URLS", urls.join(", "));
    expect(await readProxyUrls()).toEqual(urls);
    const now = vi.spyOn(Date, "now").mockReturnValue(Date.now());
    try {
      expect(await selectProxy(target, urls, warnings)).toEqual({
        server: backup.url,
        username: "user",
        password: "p@ss",
      });
      expect(backup.requests).toEqual([
        {
          target: "provider.invalid:443",
          auth: "Basic " + Buffer.from("user:p@ss").toString("base64"),
        },
      ]);
      await selectProxy(target, urls, warnings);
      expect(primary.requests).toHaveLength(1);
      now.mockReturnValue(Date.now() + 61_000);
      await selectProxy(target, urls, warnings);
      expect(primary.requests).toHaveLength(2);
      expect(warnings.join(" ")).not.toMatch(/user|p@ss|private/);
    } finally {
      now.mockRestore();
    }
  });

  it.each([407, 403])(
    "stops on HTTP %i without opening a browser or sending a prompt",
    async (status) => {
      const primary = await endpoint(status);
      const backup = await endpoint(200);
      vi.stubEnv("OPENPEEC_PROXY_URLS", [primary.url, backup.url].join(","));
      const result = await runMonitor({
        browser: { engine: "playwright" },
        sessionMode: "guest",
        navigation: { url: target, domainHops: [] },
      });
      expect(result.status).toBe("blocked");
      expect(result.responseSummary).toContain(
        status === 407
          ? "Proxy authentication failed"
          : "Proxy configuration error"
      );
      expect(backup.requests).toHaveLength(0);
      expect(result.citations).toEqual([]);
    }
  );

  it("never falls back to direct access when a proxy is required", async () => {
    const bad = await endpoint(502);
    await expect(selectProxy(target, [bad.url], [])).rejects.toThrow(
      "Proxy connection failed"
    );
    await expect(
      selectProxy(target, ["http://user:secret@bad:not-a-port"], [])
    ).rejects.toThrow(
      /^Proxy configuration error: entry 1 must be an HTTP proxy URL. Percent-encode credentials\.$/
    );
    expect(await selectProxy(target, [], [])).toBeUndefined();
  });
});
