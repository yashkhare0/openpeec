import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import { ConvexHttpClient } from "convex/browser";

import { api } from "../convex/_generated/api.js";
import {
  buildPromptGenerationPrompt,
  normalizePromptGenerationOutput,
  parseJsonContent,
  promptGenerationSchema,
  stripHtmlText,
} from "./prompt-generation-core.mjs";

const DEFAULT_LOCAL_CONVEX_URL = "http://127.0.0.1:3210";
const DEFAULT_BRIDGE_BASE_URL = "http://127.0.0.1:8081/v1";
const DEFAULT_BRIDGE_API_KEY = "change-me";
const DEFAULT_BRIDGE_MODEL = "gpt-5.5:medium";
const DEFAULT_BRIDGE_REQUEST_TIMEOUT_MS = 30 * 60_000;

function parseArgs(argv) {
  const args = {
    once: false,
    pollIntervalMs: 10000,
    maxConcurrent: 1,
    staleThresholdMs: undefined,
    staleRecoveryIntervalMs: undefined,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--once") {
      args.once = true;
      continue;
    }
    if (token === "--poll-interval-ms") {
      args.pollIntervalMs = Number(argv[index + 1] ?? args.pollIntervalMs);
      index += 1;
      continue;
    }
    if (token === "--max-concurrent") {
      args.maxConcurrent = Number(argv[index + 1] ?? args.maxConcurrent);
      index += 1;
      continue;
    }
    if (token === "--stale-threshold-ms") {
      args.staleThresholdMs = Number(argv[index + 1]);
      index += 1;
      continue;
    }
    if (token === "--stale-recovery-interval-ms") {
      args.staleRecoveryIntervalMs = Number(argv[index + 1]);
      index += 1;
    }
  }

  return args;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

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

async function resolveConvexUrl() {
  return (await resolveEnvValue("VITE_CONVEX_URL")) ?? DEFAULT_LOCAL_CONVEX_URL;
}

export function isTransientConvexError(error) {
  const haystack = errorMessage(error).toLowerCase();
  return (
    haystack.includes("fetch failed") ||
    haystack.includes("failed to fetch") ||
    haystack.includes("networkerror") ||
    haystack.includes("network error") ||
    haystack.includes("econnrefused") ||
    haystack.includes("socket hang up") ||
    haystack.includes("timeout") ||
    haystack.includes("timed out") ||
    haystack.includes("maximum duration") ||
    haystack.includes("temporarily unavailable") ||
    haystack.includes("could not find public function") ||
    haystack.includes("did you forget to run")
  );
}

function isStaleThresholdValidatorMismatch(error) {
  const haystack = errorMessage(error).toLowerCase();
  return (
    haystack.includes("stalethresholdms") &&
    (haystack.includes("extra field") ||
      haystack.includes("unexpected field") ||
      haystack.includes("object contains"))
  );
}

async function waitForBackendReady(client, args) {
  while (true) {
    try {
      await client.query(api.analytics.getQueueStatus, {});
      return;
    } catch (error) {
      if (args.once) {
        throw error;
      }
      console.warn(
        `[prompt-generation] Convex not ready yet: ${errorMessage(error)}. Retrying in ${args.pollIntervalMs}ms`
      );
      await sleep(args.pollIntervalMs);
    }
  }
}

async function resolveBridgeConfig() {
  const baseUrl =
    (await resolveEnvValue("AI_BASE_URL")) ?? DEFAULT_BRIDGE_BASE_URL;
  const apiKey =
    (await resolveEnvValue("AI_API_KEY")) ??
    (await resolveEnvValue("CODEX_BRIDGE_API_KEY")) ??
    DEFAULT_BRIDGE_API_KEY;
  const model =
    (await resolveEnvValue("AI_MODEL")) ??
    (await resolveEnvValue("CODEX_BRIDGE_MODEL")) ??
    DEFAULT_BRIDGE_MODEL;

  return {
    baseUrl: baseUrl.replace(/\/+$/, ""),
    apiKey,
    model,
    requestTimeoutMs: DEFAULT_BRIDGE_REQUEST_TIMEOUT_MS,
  };
}

async function isBridgeAvailable(bridge) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 3000);
  try {
    const response = await fetch(`${bridge.baseUrl}/models`, {
      headers: {
        Authorization: `Bearer ${bridge.apiKey}`,
      },
      signal: controller.signal,
    });
    return response.ok;
  } catch {
    return false;
  } finally {
    clearTimeout(timeout);
  }
}

function websiteUrlForClaim(claimed) {
  if (claimed.websiteUrl) {
    return claimed.websiteUrl;
  }
  const domain = claimed.entity.ownedDomains?.[0];
  if (!domain) {
    return undefined;
  }
  return domain.startsWith("http") ? domain : `https://${domain}`;
}

async function fetchWebsiteResearch(claimed) {
  const websiteUrl = websiteUrlForClaim(claimed);
  if (!websiteUrl) {
    return "";
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 15000);
  try {
    const response = await fetch(websiteUrl, {
      redirect: "follow",
      signal: controller.signal,
      headers: {
        "User-Agent":
          "OpenPeec prompt generation research worker (+https://openpeec.ai)",
      },
    });
    if (!response.ok) {
      return `Website fetch failed for ${websiteUrl}: ${response.status}`;
    }
    const html = await response.text();
    return stripHtmlText(html);
  } catch (error) {
    return `Website fetch failed for ${websiteUrl}: ${errorMessage(error)}`;
  } finally {
    clearTimeout(timeout);
  }
}

function parseSseChatContent(body) {
  let content = "";
  for (const block of body.split(/\r?\n\r?\n/)) {
    for (const line of block.split(/\r?\n/)) {
      if (!line.startsWith("data:")) {
        continue;
      }
      const data = line.slice("data:".length).trim();
      if (!data || data === "[DONE]") {
        continue;
      }

      const payload = JSON.parse(data);
      if (payload?.error?.message) {
        throw new Error(
          `Codex bridge request failed: ${payload.error.message}`
        );
      }

      const choice = payload?.choices?.[0];
      const deltaContent = choice?.delta?.content;
      const messageContent = choice?.message?.content;
      if (typeof deltaContent === "string") {
        content += deltaContent;
      }
      if (typeof messageContent === "string") {
        content += messageContent;
      }
    }
  }
  return content;
}

export function parseChatCompletionContent(body, contentType = "") {
  if (contentType.toLowerCase().includes("text/event-stream")) {
    return parseSseChatContent(body);
  }

  const payload = JSON.parse(body);
  return payload?.choices?.[0]?.message?.content ?? "";
}

async function callBridge(bridge, claimed, websiteResearch) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), bridge.requestTimeoutMs);

  let response;
  try {
    response = await fetch(`${bridge.baseUrl}/chat/completions`, {
      method: "POST",
      signal: controller.signal,
      headers: {
        Authorization: `Bearer ${bridge.apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model: bridge.model,
        messages: [
          {
            role: "system",
            content:
              "You are a precise GEO/AEO prompt strategist. Return only valid JSON matching the schema.",
          },
          {
            role: "user",
            content: buildPromptGenerationPrompt(claimed, websiteResearch),
          },
        ],
        response_format: {
          type: "json_schema",
          json_schema: {
            name: "entity_prompt_generation",
            schema: promptGenerationSchema(),
          },
        },
        stream: true,
      }),
    });
  } catch (error) {
    if (error instanceof Error && error.name === "AbortError") {
      throw new Error(
        `Codex bridge request timed out after ${bridge.requestTimeoutMs}ms`
      );
    }
    throw error;
  } finally {
    clearTimeout(timeout);
  }

  const body = await response.text();
  if (!response.ok) {
    throw new Error(`Codex bridge request failed: ${response.status} ${body}`);
  }

  const content = parseChatCompletionContent(
    body,
    response.headers.get("content-type") ?? ""
  );
  return normalizePromptGenerationOutput(parseJsonContent(content));
}

function startGenerationHeartbeat(client, generationId, runner, workerConfig) {
  const intervalMs = Math.max(
    10_000,
    Math.min(60_000, Math.floor(workerConfig.staleThresholdMs / 3))
  );
  let heartbeatInFlight = false;

  const beat = async () => {
    if (heartbeatInFlight) {
      return;
    }
    heartbeatInFlight = true;
    try {
      const result = await client.mutation(
        api.analytics.heartbeatEntityPromptGeneration,
        {
          generationId,
          runner,
        }
      );
      if (!result.ok) {
        console.warn(
          `[prompt-generation] heartbeat skipped for ${String(generationId)}: ${result.status}`
        );
      }
    } catch (error) {
      console.warn(
        `[prompt-generation] heartbeat failed for ${String(generationId)}: ${errorMessage(error)}`
      );
    } finally {
      heartbeatInFlight = false;
    }
  };

  const timer = setInterval(() => {
    void beat();
  }, intervalMs);

  return () => clearInterval(timer);
}

async function processClaimedGeneration(
  client,
  bridge,
  claimed,
  runner,
  workerConfig
) {
  const stopHeartbeat = startGenerationHeartbeat(
    client,
    claimed.generationId,
    runner,
    workerConfig
  );
  try {
    const websiteResearch = await fetchWebsiteResearch(claimed);
    const result = await callBridge(bridge, claimed, websiteResearch);
    await client.mutation(api.analytics.completeEntityPromptGeneration, {
      generationId: claimed.generationId,
      status: "success",
      model: bridge.model,
      entitySummary: result.entitySummary,
      competitorNotes: result.competitorNotes,
      warnings: result.warnings,
      groups: result.groups,
    });
  } catch (error) {
    await client.mutation(api.analytics.completeEntityPromptGeneration, {
      generationId: claimed.generationId,
      status: "failed",
      model: bridge.model,
      error: errorMessage(error),
    });
    throw error;
  } finally {
    stopHeartbeat();
  }
}

function resolveWorkerConfig(args) {
  return {
    maxConcurrent: Math.max(1, Math.floor(args.maxConcurrent ?? 1)),
    staleThresholdMs: Math.max(
      60_000,
      Math.floor(args.staleThresholdMs ?? 15 * 60_000)
    ),
    staleRecoveryIntervalMs: Math.max(
      5_000,
      Math.floor(args.staleRecoveryIntervalMs ?? 30_000)
    ),
  };
}

async function maybeRecoverStaleGenerations(client, workerConfig, state) {
  const now = Date.now();
  if (
    state.lastRecoveryAt &&
    now - state.lastRecoveryAt < workerConfig.staleRecoveryIntervalMs
  ) {
    return;
  }

  state.lastRecoveryAt = now;
  let recovered;
  try {
    recovered = await client.mutation(
      api.analytics.recoverStaleEntityPromptGenerations,
      {
        olderThanMs: workerConfig.staleThresholdMs,
        runner: "local-codex-prompt-generation-worker",
        error:
          "Recovered stale prompt curation job after worker interruption or timeout watchdog.",
      }
    );
  } catch (error) {
    if (!isTransientConvexError(error)) {
      throw error;
    }
    console.warn(
      `[prompt-generation] Stale recovery is not ready yet: ${errorMessage(error)}`
    );
    return;
  }
  if (recovered.recoveredCount > 0) {
    console.warn(
      `[prompt-generation] Recovered ${recovered.recoveredCount} stale curation job(s).`
    );
  }
}

async function claimNextGeneration(client, runner, workerConfig, args) {
  try {
    return await client.mutation(
      api.analytics.claimNextEntityPromptGeneration,
      {
        runner,
        maxConcurrent: workerConfig.maxConcurrent,
        staleThresholdMs: workerConfig.staleThresholdMs,
      }
    );
  } catch (error) {
    if (isStaleThresholdValidatorMismatch(error)) {
      return await client.mutation(
        api.analytics.claimNextEntityPromptGeneration,
        {
          runner,
          maxConcurrent: workerConfig.maxConcurrent,
        }
      );
    }
    if (args.once || !isTransientConvexError(error)) {
      throw error;
    }
    console.warn(
      `[prompt-generation] Claim failed: ${errorMessage(error)}. Waiting for Convex and retrying.`
    );
    await waitForBackendReady(client, args);
    return null;
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const client = new ConvexHttpClient(await resolveConvexUrl());
  const bridge = await resolveBridgeConfig();
  const runner = "local-codex-prompt-generation-worker";
  const workerConfig = resolveWorkerConfig(args);
  const state = {
    lastRecoveryAt: 0,
  };

  await waitForBackendReady(client, args);

  while (true) {
    await maybeRecoverStaleGenerations(client, workerConfig, state);

    if (!(await isBridgeAvailable(bridge))) {
      const message = `[prompt-generation] Codex bridge unavailable at ${bridge.baseUrl}; waiting before claiming jobs`;
      if (args.once) {
        throw new Error(message);
      }
      console.warn(message);
      await sleep(args.pollIntervalMs);
      continue;
    }

    const claimed = await claimNextGeneration(
      client,
      runner,
      workerConfig,
      args
    );

    if (!claimed) {
      if (args.once) {
        return;
      }
      await sleep(args.pollIntervalMs);
      continue;
    }

    try {
      await processClaimedGeneration(
        client,
        bridge,
        claimed,
        runner,
        workerConfig
      );
      console.log(
        `[prompt-generation] generated prompts for ${claimed.entity.name}`
      );
    } catch (error) {
      console.error(
        `[prompt-generation] failed ${String(claimed.generationId)}: ${errorMessage(error)}`
      );
    }

    if (args.once) {
      return;
    }
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    console.error(`[prompt-generation] ${errorMessage(error)}`);
    process.exit(1);
  });
}
