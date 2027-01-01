import fs from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { pathToFileURL } from "node:url";

import { ConvexHttpClient } from "convex/browser";

import { api } from "../convex/_generated/api.js";
import {
  CAMOUFOX_ENGINE,
  browserEngineRunnerName,
  normalizeBrowserEngine,
} from "./browser-engine.mjs";
import {
  DEFAULT_CAMOUFOX_STORAGE_STATE_PATH,
  DEFAULT_OPENAI_USER_DATA_DIR,
  getRunnerPreflight,
  readJsonFile,
  resolvePathIfRelative,
  resolveSessionMode,
  runMonitor,
} from "./run-monitor.mjs";

const DEFAULT_LOCAL_CONVEX_URL = "http://127.0.0.1:3210";

export function parseArgs(argv) {
  const args = {
    config: "runner/example.monitor.json",
    once: false,
    headed: false,
    pollIntervalMs: 10000,
    maxConcurrent: undefined,
    maxAttempts: undefined,
    staleThresholdMs: undefined,
    staleRecoveryIntervalMs: undefined,
  };

  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--config") {
      args.config = argv[index + 1];
      index += 1;
      continue;
    }
    if (token === "--once") {
      args.once = true;
      continue;
    }
    if (token === "--pause-on-block") {
      args.pausedProviders ??= new Set();
      continue;
    }
    if (token === "--skip-provider") {
      args.pausedProviders ??= new Set();
      const slug = argv[++index];
      if (!slug || slug.startsWith("-"))
        throw new Error("Specify a provider to skip.");
      args.pausedProviders.add(slug);
      continue;
    }
    if (token === "--headed" || token === "--headless") {
      args.headed = token === "--headed";
      args.headless = token === "--headless";
      continue;
    }
    if (token === "--poll-interval-ms") {
      args.pollIntervalMs = Number(argv[index + 1] ?? args.pollIntervalMs);
      index += 1;
      continue;
    }
    if (token === "--max-concurrent") {
      args.maxConcurrent = Number(argv[index + 1]);
      index += 1;
      continue;
    }
    if (token === "--max-attempts") {
      args.maxAttempts = Number(argv[index + 1]);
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

  if (!Number.isFinite(args.pollIntervalMs) || args.pollIntervalMs <= 0) {
    throw new Error("--poll-interval-ms must be a positive number.");
  }
  return args;
}

function sleep(ms) {
  return new Promise((resolve) => {
    setTimeout(resolve, ms);
  });
}

function errorMessage(error) {
  return error instanceof Error ? error.message : String(error);
}

function isTransientConvexError(error) {
  const message = errorMessage(error).toLowerCase();
  return (
    message.includes("fetch failed") ||
    message.includes("failed to fetch") ||
    message.includes("networkerror") ||
    message.includes("network error") ||
    message.includes("econnrefused") ||
    message.includes("econnreset") ||
    message.includes("etimedout") ||
    message.includes("socket hang up") ||
    message.includes("could not find public function") ||
    message.includes("server error")
  );
}

function configuredBrowserEngine(config) {
  return normalizeBrowserEngine(
    config.browser?.engine ??
      config.browserEngine ??
      process.env.OPENPEEC_BROWSER_ENGINE
  );
}

async function readEnvFile(filePath) {
  try {
    const content = await fs.readFile(filePath, "utf8");
    return content;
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

async function resolveConvexUrl() {
  if (process.env.VITE_CONVEX_URL) {
    return process.env.VITE_CONVEX_URL;
  }

  const cwd = process.cwd();
  const envLocal = await readEnvFile(path.join(cwd, ".env.local"));
  const fromLocal = parseEnvValue(envLocal, "VITE_CONVEX_URL");
  if (fromLocal) {
    return fromLocal;
  }

  const env = await readEnvFile(path.join(cwd, ".env"));
  return parseEnvValue(env, "VITE_CONVEX_URL") ?? DEFAULT_LOCAL_CONVEX_URL;
}

async function waitForBackendReady(client, cliArgs) {
  while (true) {
    try {
      await client.query(api.analytics.getQueueStatus, {});
      return;
    } catch (error) {
      if (cliArgs.once) {
        throw error;
      }
      console.warn(
        `[queue-worker] Convex not ready yet: ${errorMessage(error)}. Retrying in ${cliArgs.pollIntervalMs}ms`
      );
      await sleep(cliArgs.pollIntervalMs);
    }
  }
}

export function resolveWorkerConfig(baseConfig, cliArgs) {
  const worker = baseConfig.worker ?? {};
  function setting(key, fallback, minimum) {
    const value = Number(cliArgs[key] ?? worker[key] ?? fallback);
    if (!Number.isFinite(value)) {
      throw new Error(
        `Invalid worker setting: ${key} must be a finite number.`
      );
    }
    return Math.max(minimum, Math.floor(value));
  }
  const sessionMode = resolveSessionMode(baseConfig);
  const provider = baseConfig.provider ?? "openai";
  const browserEngine = configuredBrowserEngine(baseConfig);
  const effectiveUserDataDir =
    browserEngine === CAMOUFOX_ENGINE
      ? null
      : (baseConfig?.browser?.userDataDir ??
        (sessionMode === "stored" && provider === "openai"
          ? DEFAULT_OPENAI_USER_DATA_DIR
          : null));
  const hasPersistentProfile =
    sessionMode === "stored" && Boolean(effectiveUserDataDir);
  const requestedMaxConcurrent = setting("maxConcurrent", 1, 1);

  return {
    browserEngine,
    runnerName: browserEngineRunnerName(browserEngine, "worker"),
    maxConcurrent: hasPersistentProfile ? 1 : requestedMaxConcurrent,
    maxAttempts: setting("maxAttempts", 2, 1),
    staleThresholdMs: setting("staleThresholdMs", 600_000, 60_000),
    staleRecoveryIntervalMs: setting("staleRecoveryIntervalMs", 30_000, 5_000),
  };
}

export function buildRunConfig(baseConfig, claimedRun) {
  const configuredResponseTimeout =
    baseConfig?.timing?.responseTimeoutMs ?? 300000;
  const navigationUrl =
    claimedRun.prompt.providerUrl ??
    baseConfig.navigation?.url ??
    baseConfig.deepLink?.url ??
    "https://chatgpt.com/";
  const provider =
    claimedRun.prompt.providerSlug ?? baseConfig.provider ?? "openai";
  const baseProvider = baseConfig.provider ?? "openai";
  const providerChanged = provider !== baseProvider;
  const submitStrategy =
    claimedRun.prompt.submitStrategy ??
    baseConfig.prompt?.submitStrategy ??
    baseConfig.navigation?.submitStrategy ??
    baseConfig.deepLink?.submitStrategy ??
    "type";
  const promptQueryParam =
    submitStrategy === "deeplink"
      ? (claimedRun.prompt.promptQueryParam ??
        baseConfig.navigation?.promptQueryParam ??
        baseConfig.deepLink?.promptQueryParam ??
        (provider === "openai" ? "q" : undefined))
      : null;
  const browserEngine = configuredBrowserEngine(baseConfig);
  const useCamoufox = browserEngine === CAMOUFOX_ENGINE;
  const baseSessionMode = baseConfig.sessionMode ?? baseConfig.session?.mode;
  const sessionMode = resolveSessionMode({
    ...baseConfig,
    sessionMode: claimedRun.prompt.sessionMode ?? baseSessionMode,
  });
  const useStoredSession = sessionMode === "stored";
  const userDataDirFromQueue =
    claimedRun.prompt.sessionProfileDir ??
    (providerChanged ? undefined : baseConfig.browser?.userDataDir);
  const userDataDir =
    useStoredSession && !useCamoufox
      ? (userDataDirFromQueue ??
        (provider === "openai" ? DEFAULT_OPENAI_USER_DATA_DIR : undefined))
      : undefined;
  const storageStatePath = useStoredSession
    ? ((providerChanged ? undefined : baseConfig.browser?.storageStatePath) ??
      (useCamoufox && provider === "openai"
        ? DEFAULT_CAMOUFOX_STORAGE_STATE_PATH
        : useCamoufox && ["google-ai-mode", "mistral"].includes(provider)
          ? `runner/${provider}.storage-state.json`
          : undefined))
    : undefined;

  return {
    ...baseConfig,
    promptId: claimedRun.prompt.id,
    runLabel: claimedRun.runLabel,
    sessionMode,
    sessionJson: useStoredSession
      ? (claimedRun.prompt.providerSessionJson ??
        (providerChanged ? undefined : baseConfig.sessionJson))
      : undefined,
    authProfile:
      useStoredSession && !providerChanged ? baseConfig.authProfile : undefined,
    provider,
    platform: baseConfig.platform ?? "web",
    browser: {
      ...(baseConfig.browser ?? {}),
      engine: browserEngine,
      userDataDir,
      storageStatePath,
    },
    navigation: {
      ...(baseConfig.deepLink ?? {}),
      ...(baseConfig.navigation ?? {}),
      url: navigationUrl,
      promptQueryParam,
      submitStrategy,
    },
    prompt: {
      ...(providerChanged ? {} : (baseConfig.prompt ?? {})),
      text: claimedRun.prompt.promptText,
      submitStrategy,
    },
    extraction: providerChanged ? undefined : baseConfig.extraction,
    assertions: providerChanged ? undefined : baseConfig.assertions,
    ingest: {
      target: "none",
    },
    timing: {
      ...(baseConfig.timing ?? {}),
      responseTimeoutMs: configuredResponseTimeout,
    },
  };
}

function stripRetrySuffix(runLabel) {
  return String(runLabel ?? "")
    .replace(/\s+\[retry\s+\d+\]\s*$/i, "")
    .trim();
}

export function buildRetryLabel(runLabel, attempt) {
  const baseLabel = stripRetrySuffix(runLabel) || "Manual run";
  return `${baseLabel} [retry ${attempt}]`;
}

export function shouldAutoRetry(result, runContext, maxAttempts = 2) {
  if (result.status !== "failed") {
    return false;
  }

  const attempt =
    typeof runContext === "object" && runContext !== null
      ? (runContext.attempt ?? 1)
      : 1;
  if (attempt >= maxAttempts) {
    return false;
  }

  const haystack =
    `${result.summary ?? result.responseSummary ?? ""} ${(result.warnings ?? []).join(" ")}`.toLowerCase();
  const nonRetriablePatterns = [
    "access blocker detected",
    "access was blocked before the prompt could run",
    "security verification process",
    "verify you are human",
    "checking your browser",
    "just a moment",
    "challenges.cloudflare.com",
    "proxy configuration error",
    "proxy authentication",
    "err_invalid_auth_credentials",
    "err_proxy_auth",
  ];
  if (nonRetriablePatterns.some((pattern) => haystack.includes(pattern))) {
    return false;
  }

  return (
    haystack.includes("response container not found after submit") ||
    haystack.includes("did not produce a usable assistant response") ||
    haystack.includes("timeout") ||
    haystack.includes("timed out") ||
    haystack.includes("before timing out") ||
    /within \d+ms\b/.test(haystack) ||
    haystack.includes("proxy connection failed") ||
    /\b(?:err_(?:proxy_connection_failed|tunnel_connection_failed|connection_reset|connection_closed|network_changed)|ns_error_(?:proxy_connection_refused|net_reset)|econnreset|etimedout)\b/.test(
      haystack
    )
  );
}

async function queueRetry(client, claimedRun) {
  const nextAttempt = (claimedRun.attempt ?? 1) + 1;
  return await client.mutation(api.analytics.retryPromptRun, {
    runId: claimedRun.runId,
    label: buildRetryLabel(claimedRun.runLabel, nextAttempt),
  });
}

async function saveCompletion(client, payload) {
  // A dropped response can mean Convex already committed the result.
  // Replay the identical completion, never the browser task or retry mutation.
  for (let attempt = 0; ; attempt++) {
    try {
      return await client.mutation(api.analytics.completePromptRun, payload);
    } catch (error) {
      if (attempt >= 4 || !isTransientConvexError(error)) throw error;
      console.warn(
        `[queue-worker] Connection lost saving run ${payload.runId}. Retrying completion.`
      );
      await sleep(1000 * 2 ** attempt);
    }
  }
}

function startHeartbeat(client, runId, workerConfig) {
  const threshold = workerConfig.staleThresholdMs ?? 600_000;
  const expiresAt = Date.now() + 2 * threshold;
  let pending = false;
  const interval = setInterval(
    async () => {
      // Let stale recovery take over if the browser itself stops responding.
      if (Date.now() >= expiresAt) {
        clearInterval(interval);
        return;
      }
      if (pending) return;
      pending = true;
      try {
        const heartbeat = await client.mutation(
          api.analytics.heartbeatPromptRun,
          {
            runId,
            runner: workerConfig.runnerName,
          }
        );
        if (heartbeat?.ok === false) clearInterval(interval);
      } catch (error) {
        console.warn(
          `[queue-worker] Heartbeat failed for run ${runId}: ${errorMessage(error)}`
        );
      } finally {
        pending = false;
      }
    },
    Math.min(threshold / 3, 60_000)
  );
  interval.unref?.();
  return interval;
}

export async function maybeRecoverStaleRuns(client, workerConfig, state) {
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
      api.analytics.recoverStaleRunningPromptRuns,
      {
        olderThanMs: workerConfig.staleThresholdMs,
        browserEngine: workerConfig.browserEngine,
        runner: workerConfig.runnerName,
        summary:
          "Recovered stale running job after worker interruption or timeout watchdog.",
      }
    );
  } catch (error) {
    if (!isTransientConvexError(error)) {
      throw error;
    }
    console.warn(
      `[queue-worker] Stale recovery is not ready yet: ${errorMessage(error)}`
    );
    return;
  }
  if (recovered.recoveredCount > 0) {
    console.warn(
      `[queue-worker] Recovered ${recovered.recoveredCount} stale running run(s).`
    );
  }
}

async function claimNextRun(client, workerConfig, cliArgs) {
  try {
    return await client.mutation(api.analytics.claimNextQueuedPromptRun, {
      runner: workerConfig.runnerName,
      browserEngine: workerConfig.browserEngine,
      maxConcurrent: workerConfig.maxConcurrent,
      ...(cliArgs.pausedProviders && {
        pausedProviders: [...cliArgs.pausedProviders],
      }),
    });
  } catch (error) {
    if (cliArgs.once || !isTransientConvexError(error)) {
      throw error;
    }
    console.warn(
      `[queue-worker] Claim failed: ${errorMessage(error)}. Waiting for Convex and retrying.`
    );
    await waitForBackendReady(client, cliArgs);
    return null;
  }
}

async function processClaimedRun(
  client,
  baseConfig,
  claimedRun,
  cliArgs,
  workerConfig
) {
  const heartbeat = startHeartbeat(client, claimedRun.runId, workerConfig);
  let result;
  let runConfig;
  try {
    runConfig = buildRunConfig(baseConfig, claimedRun);
    result = await runMonitor(runConfig, {
      headed: cliArgs.headed,
      ingest: false,
    });
  } catch (error) {
    const finishedAt = Date.now();
    const message = errorMessage(error);
    console.error(`[queue-worker] Run ${claimedRun.runId}: ${message}`);
    result = {
      status: "failed",
      summary: message,
      finishedAt,
      latencyMs: Math.max(0, finishedAt - claimedRun.startedAt),
      runLabel: claimedRun.runLabel,
      warnings: [message],
      citations: [],
    };
  }

  const slug = claimedRun.prompt.providerSlug;
  if (result.status === "blocked" && slug && cliArgs.pausedProviders) {
    cliArgs.pausedProviders.add(slug);
    console.warn(
      `[queue-worker] Paused ${slug} after an access block. Check provider access and restart this worker to resume queued requests.`
    );
  }
  try {
    const completion = await saveCompletion(client, {
      runId: claimedRun.runId,
      status: result.status,
      finishedAt: result.finishedAt,
      latencyMs: result.latencyMs,
      responseText: result.responseText || undefined,
      responseSummary: result.responseSummary || result.summary,
      visibilityScore: result.visibilityScore,
      citationQualityScore: result.citationQualityScore,
      averageCitationPosition: result.averageCitationPosition ?? undefined,
      sourceCount: result.sourceCount,
      runLabel: result.runLabel,
      deeplinkUsed: result.deeplinkUsed,
      evidencePath: result.evidencePath ?? undefined,
      output: result.output ? JSON.stringify(result.output) : undefined,
      warnings: result.warnings?.length ? result.warnings : undefined,
      citations: result.citations,
      runner: workerConfig.runnerName,
      browserEngine: workerConfig.browserEngine,
      sessionMode: runConfig?.sessionMode,
    });
    if (completion?.ignored && !completion.replay) {
      console.warn(
        `[queue-worker] Run ${claimedRun.runId} already ${completion.status}. Discarded late completion.`
      );
      return false;
    }
  } catch (error) {
    console.error(
      `[queue-worker] Failed to save ${result.status} result for ${claimedRun.runId}: ${errorMessage(error)}`
    );
    return false;
  } finally {
    clearInterval(heartbeat);
  }

  console.log(
    `[queue-worker] ${claimedRun.prompt.excerpt}: ${result.status} with ${result.citations?.length ?? 0} citations`
  );
  if (shouldAutoRetry(result, claimedRun, workerConfig.maxAttempts)) {
    try {
      await queueRetry(client, claimedRun);
      console.log(
        `[queue-worker] ${claimedRun.prompt.excerpt}: auto-requeued as attempt ${(claimedRun.attempt ?? 1) + 1}`
      );
    } catch (error) {
      console.error(
        `[queue-worker] Failed to queue retry for ${claimedRun.runId}: ${errorMessage(error)}`
      );
    }
  }
  return result.status === "success";
}

export async function processClaimedRunGroup(
  client,
  baseConfig,
  claimedGroup,
  cliArgs,
  workerConfig
) {
  console.log(
    `[queue-worker] Starting group ${claimedGroup.runGroupId} with ${claimedGroup.runs.length} provider run(s).`
  );

  const results = await Promise.allSettled(
    claimedGroup.runs.map((claimedRun) =>
      processClaimedRun(client, baseConfig, claimedRun, cliArgs, workerConfig)
    )
  );

  return results.every(
    (result) => result.status === "fulfilled" && result.value
  );
}

async function main() {
  const cliArgs = parseArgs(process.argv.slice(2));
  const convexUrl = await resolveConvexUrl();

  const baseConfig = await readJsonFile(resolvePathIfRelative(cliArgs.config));
  if (cliArgs.headless) {
    baseConfig.browser = { ...baseConfig.browser, headless: true };
  }
  const workerConfig = resolveWorkerConfig(baseConfig, cliArgs);
  const client = new ConvexHttpClient(convexUrl);
  const activeTasks = new Set();
  const workerState = {
    lastRecoveryAt: 0,
    lastPreflightReason: null,
  };
  let hadFailure = false;

  try {
    await waitForBackendReady(client, cliArgs);

    while (true) {
      await maybeRecoverStaleRuns(client, workerConfig, workerState);

      let claimedAny = false;
      while (activeTasks.size < workerConfig.maxConcurrent) {
        const preflight = await getRunnerPreflight(baseConfig);
        if (!preflight.ok) {
          if (cliArgs.once) {
            console.error(`[queue-worker] ${preflight.reason}`);
            hadFailure = true;
            break;
          }
          if (workerState.lastPreflightReason !== preflight.reason) {
            console.warn(`[queue-worker] ${preflight.reason}`);
            workerState.lastPreflightReason = preflight.reason;
          }
          break;
        }

        workerState.lastPreflightReason = null;
        const claimedRun = await claimNextRun(client, workerConfig, cliArgs);
        if (!claimedRun) {
          break;
        }

        claimedAny = true;
        let task;
        task = processClaimedRun(
          client,
          baseConfig,
          claimedRun,
          cliArgs,
          workerConfig
        )
          .then((ok) => {
            hadFailure = hadFailure || !ok;
          })
          .catch((error) => {
            hadFailure = true;
            console.error(
              `[queue-worker] Unhandled error for ${claimedRun.runId}: ${errorMessage(error)}`
            );
          })
          .finally(() => {
            activeTasks.delete(task);
          });
        activeTasks.add(task);
      }

      if (cliArgs.once && activeTasks.size === 0 && !claimedAny) {
        break;
      }

      if (activeTasks.size > 0) {
        await Promise.race(activeTasks);
        continue;
      }

      await sleep(cliArgs.pollIntervalMs);
    }
  } finally {
    if (activeTasks.size > 0) {
      await Promise.allSettled(activeTasks);
    }
  }

  if (hadFailure) {
    process.exitCode = 1;
  }
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  main().catch((error) => {
    const message = errorMessage(error);
    console.error(`[queue-worker] ${message}`);
    process.exit(1);
  });
}
