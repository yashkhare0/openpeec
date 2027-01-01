import { readFile } from "node:fs/promises";
import { request } from "node:http";
import { parseEnv } from "node:util";

const configError = (reason) =>
  new Error(`Proxy configuration error: ${reason}`);

// Keep credentials out of saved configs, browser command lines and run output.
export async function readProxyUrls() {
  for (const file of [null, ".env.local", ".env"]) {
    let env = process.env;
    if (file) {
      try {
        env = parseEnv(await readFile(file, "utf8"));
      } catch (error) {
        if (error.code === "ENOENT") continue;
        throw configError(`cannot read ${file}.`);
      }
    }
    const value =
      env.OPENPEEC_PROXY_URLS?.trim() || env.OPENPEEC_PROXY_URL?.trim();
    if (value) return value.split(",").map((entry) => entry.trim());
  }
  return [];
}

function parseProxy(value, index) {
  try {
    const url = new URL(value);
    if (
      !/^http:\/\//i.test(value) ||
      url.pathname !== "/" ||
      url.search ||
      url.hash ||
      /[\s\\]/.test(value)
    ) {
      throw new Error();
    }
    const proxy = { server: url.origin };
    if (url.username || url.password) {
      const username = decodeURIComponent(url.username);
      if (!username || username.includes(":")) throw new Error();
      proxy.username = username;
      proxy.password = decodeURIComponent(url.password);
    }
    return proxy;
  } catch {
    throw configError(
      `entry ${index + 1} must be an HTTP proxy URL. Percent-encode credentials.`
    );
  }
}

// Check the actual HTTPS tunnel before starting a browser. No prompt, cookies,
// path or query are sent. Never resubmit a prompt to test a different route.
function checkTunnel(proxy, authority) {
  return new Promise((resolve) => {
    const headers = { Host: authority };
    if (proxy.username) {
      const token = Buffer.from(`${proxy.username}:${proxy.password}`).toString(
        "base64"
      );
      headers["Proxy-Authorization"] = `Basic ${token}`;
    }
    const req = request(proxy.server, {
      method: "CONNECT",
      path: authority,
      headers,
      agent: false,
      signal: AbortSignal.timeout(5000),
    });
    req.once("connect", (response, socket) => {
      socket.destroy();
      resolve(response.statusCode);
    });
    req.once("error", () => resolve(0));
    req.end();
  });
}

const cooldowns = new Map();

export async function selectProxy(target, urls, warnings) {
  if (!urls.length) return undefined;
  if (urls.length > 3) throw configError("configure at most three endpoints.");
  const proxies = urls.map(parseProxy);
  if (!target) return proxies[0];
  const url = new URL(target);
  if (url.protocol !== "https:") return proxies[0];
  const authority = `${url.hostname}:${url.port || 443}`;
  const now = Date.now();
  for (const [server, until] of cooldowns) {
    if (until <= now) cooldowns.delete(server);
  }
  // Prefer a healthy backup, but always check every endpoint before giving up.
  const ordered = proxies
    .slice()
    .sort(
      (a, b) =>
        Number(cooldowns.has(a.server)) - Number(cooldowns.has(b.server))
    );
  for (const proxy of ordered) {
    const status = await checkTunnel(proxy, authority);
    const position = proxies.indexOf(proxy) + 1;
    if (status === 200) {
      cooldowns.delete(proxy.server);
      if (position > 1)
        warnings.push(`Using backup proxy ${position} of ${proxies.length}.`);
      return proxy;
    }
    if (status === 407) {
      throw new Error(
        `Proxy authentication failed at entry ${position}. Check the worker credentials.`
      );
    }
    if (status && status < 500) {
      throw configError(
        `entry ${position} refused the provider tunnel (HTTP ${status}).`
      );
    }
    warnings.push(
      `Proxy ${position} unavailable${status ? " (HTTP " + status + ")" : ""}.`
    );
    cooldowns.set(proxy.server, Date.now() + 60_000);
  }
  throw new Error(
    "Proxy connection failed. Check the configured endpoints and retry."
  );
}
