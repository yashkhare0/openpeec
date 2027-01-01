import { lookup } from "node:dns";
import http from "node:http";
import https from "node:https";
import { BlockList, isIP } from "node:net";

const excluded = new BlockList();
for (const range of [
  "0.0.0.0/8",
  "10.0.0.0/8",
  "100.64.0.0/10",
  "127.0.0.0/8",
  "168.63.129.16/32",
  "169.254.0.0/16",
  "172.16.0.0/12",
  "192.0.0.0/24",
  "192.0.2.0/24",
  "192.88.99.0/24",
  "192.168.0.0/16",
  "198.18.0.0/15",
  "198.51.100.0/24",
  "203.0.113.0/24",
  "224.0.0.0/3",
  "2001::/23",
  "2001:db8::/32",
  "2002::/16",
  "3fff::/20",
]) {
  const [address, bits] = range.split("/");
  excluded.addSubnet(
    address,
    Number(bits),
    address.includes(":") ? "ipv6" : "ipv4"
  );
}

function isPublic({ address, family }) {
  if (family !== isIP(address)) return false;
  if (family === 4) return !excluded.check(address);
  // Only global unicast. Also excludes IPv4-mapped and translation addresses.
  return (
    family === 6 && /^[23]/.test(address) && !excluded.check(address, "ipv6")
  );
}

// Check every answer, then give the chosen address directly to the socket.
// The original hostname stays in the Host header and TLS verification.
export function publicLookup(host, _options, callback) {
  lookup(host, { all: true }, (error, records) => {
    if (error) return callback(error);
    if (!records.length || !records.every(isPublic)) {
      return callback(
        new Error("Domain did not resolve exclusively to public addresses.")
      );
    }
    const record = records.find((r) => r.family === 4) ?? records[0];
    callback(null, record.address, record.family);
  });
}

export function publicSite(domain) {
  const raw = String(domain).trim();
  const url = new URL(raw.includes("://") ? raw : "https://" + raw);
  const host = url.hostname;
  if (
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password ||
    url.port ||
    isIP(host) ||
    !host.includes(".") ||
    host.length > 253 ||
    host
      .split(".")
      .some((part) => !/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part)) ||
    /\.(localhost|local|internal|onion|home\.arpa)$/.test(host)
  ) {
    throw new Error(
      "Provide a public website domain without credentials or a custom port."
    );
  }
  return new URL(url.origin);
}

export function localLink(value, base) {
  if (!value || value.length > 2048) return;
  try {
    const url = new URL(value, base);
    const { hostname } = publicSite(url.href);
    if (
      hostname.replace(/^www\./, "") !== base.hostname.replace(/^www\./, "") ||
      (base.protocol === "https:" && url.protocol !== "https:") ||
      url.search
    )
      return;
    url.hash = "";
    return url;
  } catch {
    return;
  }
}

export function requestPage(url, signal) {
  // Node skips lookup entirely for IP literals.
  publicSite(url.href);
  const client = url.protocol === "https:" ? https : http;
  const options = {
    lookup: publicLookup,
    autoSelectFamily: false,
    agent: false,
    signal,
    headers: {
      "User-Agent": "OpenPeec/1.0",
      "Accept-Encoding": "identity",
      Accept:
        "text/html, application/xhtml+xml, application/xml, text/xml, text/plain",
    },
  };
  return new Promise((resolve, reject) => {
    client
      .get(url, options, async (res) => {
        const { statusCode: status, headers } = res;
        try {
          if (status !== 200) return resolve({ status, headers, body: "" });
          if (
            headers["content-encoding"] &&
            headers["content-encoding"] !== "identity"
          )
            throw new Error("Unsupported response encoding.");
          const chunks = [];
          let size = 0;
          for await (const chunk of res) {
            size += chunk.length;
            if (size > 1024 * 1024)
              throw new Error("Response exceeds the 1 MiB audit limit.");
            chunks.push(chunk);
          }
          resolve({
            status,
            headers,
            body: Buffer.concat(chunks).toString("utf8"),
          });
        } catch (error) {
          reject(error);
        } finally {
          res.destroy();
        }
      })
      .on("error", reject);
  });
}
