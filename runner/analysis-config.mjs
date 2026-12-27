import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";

const DEFAULT_LOCAL_CONVEX_URL = "http://127.0.0.1:3210";

const DEFAULT_BRIDGE_API_KEY = "change-me";
const DEFAULT_BRIDGE_MODEL = "gpt-5.5:medium";
const DEFAULT_BRIDGE_REQUEST_TIMEOUT_MS = 30 * 60_000;

async function readEnvFile(filePath) {
  try {
    return await fs.readFile(filePath, "utf8");
  } catch {
    return "";
  }
}

function parseEnvValue(content, key) {
  for (const rawLine of content.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    const separator = line.indexOf("=");
    if (separator === -1) continue;
    const currentKey = line.slice(0, separator).trim();
    if (currentKey !== key) continue;
    let value = line.slice(separator + 1).trim();
    const inlineComment = value.indexOf(" #");
    if (inlineComment !== -1) {
      value = value.slice(0, inlineComment).trim();
    }
    if (
      (value.startsWith('"') && value.endsWith('"')) ||
      (value.startsWith("'") && value.endsWith("'"))
    ) {
      value = value.slice(1, -1);
    }
    return value;
  }
  return undefined;
}

async function resolveEnvValue(key) {
  if (process.env[key]) {
    return process.env[key];
  }

  const cwd = process.cwd();
  const envLocal = await readEnvFile(path.join(cwd, ".env.local"));
  const localValue = parseEnvValue(envLocal, key);
  if (localValue) {
    return localValue;
  }

  const env = await readEnvFile(path.join(cwd, ".env"));
  return parseEnvValue(env, key);
}

export async function resolveConvexUrl() {
  return (await resolveEnvValue("VITE_CONVEX_URL")) ?? DEFAULT_LOCAL_CONVEX_URL;
}

export async function resolveBridgeConfig() {
  const baseUrl =
    (await resolveEnvValue("AI_BASE_URL")) ??
    `http://127.0.0.1:${(await resolveEnvValue("CODEX_BRIDGE_PORT")) || "8081"}/v1`;
  const apiKey =
    (await resolveEnvValue("AI_API_KEY")) ??
    (await resolveEnvValue("CODEX_BRIDGE_API_KEY")) ??
    DEFAULT_BRIDGE_API_KEY;
  const model =
    (await resolveEnvValue("AI_MODEL")) ??
    (await resolveEnvValue("CODEX_BRIDGE_MODEL"));

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    configuredModel: model,
    model: model || DEFAULT_BRIDGE_MODEL,
    requestTimeoutMs: DEFAULT_BRIDGE_REQUEST_TIMEOUT_MS,
  };
}

export async function isBridgeAvailable(bridge) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(`${bridge.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${bridge.apiKey}`,
      },
      signal: controller.signal,
    });
    if (!response.ok) return false;
    if (!bridge.configuredModel) {
      const models = await response.json();
      bridge.model =
        models?.defaults?.model ||
        models?.data?.[0]?.id ||
        DEFAULT_BRIDGE_MODEL;
    }
    return true;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}
