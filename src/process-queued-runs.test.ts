import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
});

vi.mock("../runner/run-monitor.mjs", async (importOriginal) => {
  const actual =
    await importOriginal<typeof import("../runner/run-monitor.mjs")>();
  return {
    ...actual,
    readJsonFile: vi.fn(),
    resolvePathIfRelative: vi.fn(),
    runMonitor: vi.fn(),
  };
});

describe("shouldAutoRetry", () => {
  beforeEach(() => {
    vi.resetModules();
  });

  it("does not retry access-gated or unauthenticated failures", async () => {
    const { shouldAutoRetry } =
      await import("../runner/process-queued-runs.mjs");

    expect(
      shouldAutoRetry(
        {
          status: "failed",
          summary: "ChatGPT access was blocked before the prompt could run.",
          warnings: [
            "Storage state not found at runner/chatgpt.storage-state.json; continuing with a fresh browser session.",
            "Access blocker detected on chatgpt.com before prompt submission; metrics are not treated as a valid monitoring run.",
          ],
        },
        "Manual run"
      )
    ).toBe(false);
  });

  it("retries first-pass response timeouts", async () => {
    const { shouldAutoRetry } =
      await import("../runner/process-queued-runs.mjs");

    expect(
      shouldAutoRetry(
        {
          status: "failed",
          summary:
            "Prompt submission did not produce a usable assistant response.",
          warnings: [
            "Response container not found after submit: page.waitForSelector: Timeout 45000ms exceeded.",
          ],
        },
        "Manual run"
      )
    ).toBe(true);
  });

  it.each([
    ["Provider flow timed out after 180s", true],
    ["Google AI Mode response did not become ready within 45000ms.", true],
    ["Response did not start within 45000ms.", true],
    ["Le Chat response did not settle within 300000ms.", true],
    ["Proxy connection failed", true],
    ["page.goto: net::ERR_PROXY_CONNECTION_FAILED", true],
    ["page.goto: NS_ERROR_NET_RESET", true],
    ["Proxy authentication failed during timeout", false],
    ["Proxy configuration error: invalid timeout", false],
    ["Unknown provider", false],
  ])("classifies transport failure %s", async (summary, retriable) => {
    const { shouldAutoRetry } =
      await import("../runner/process-queued-runs.mjs");
    const result = { status: "failed", summary };
    expect(shouldAutoRetry(result, { attempt: 1 })).toBe(retriable);
    expect(shouldAutoRetry(result, { attempt: 2 })).toBe(false);
    expect(shouldAutoRetry({ ...result, status: "blocked" }, {})).toBe(false);
  });

  it("stops retrying once the attempt limit is reached", async () => {
    const { shouldAutoRetry } =
      await import("../runner/process-queued-runs.mjs");

    expect(
      shouldAutoRetry(
        {
          status: "failed",
          summary:
            "Prompt submission did not produce a usable assistant response.",
          warnings: [
            "Response container not found after submit: page.waitForSelector: Timeout 45000ms exceeded.",
          ],
        },
        { attempt: 2 },
        2
      )
    ).toBe(false);
  });
});

describe("buildRetryLabel", () => {
  it("increments retry labels from the base run label", async () => {
    const { buildRetryLabel } =
      await import("../runner/process-queued-runs.mjs");

    expect(buildRetryLabel("Manual run", 2)).toBe("Manual run [retry 2]");
    expect(buildRetryLabel("Manual run [retry 1]", 3)).toBe(
      "Manual run [retry 3]"
    );
  });
});

describe("buildRunConfig", () => {
  it("isolates credentials between stored providers but keeps the selected provider's session", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");
    const baseConfig = {
      provider: "openai",
      browser: {
        engine: "camoufox",
        storageStatePath: "openai.json",
        userDataDir: "openai",
      },
      sessionJson: "OpenAI session",
      authProfile: { headers: { Authorization: "OpenAI token" } },
    };
    const prompt = { providerSlug: "google-ai-mode", sessionMode: "stored" };
    const config = buildRunConfig(baseConfig, { prompt });
    expect(config.authProfile).toBeUndefined();
    expect(config.sessionJson).toBeUndefined();
    expect(config.browser.userDataDir).toBeUndefined();
    expect(config.browser.storageStatePath).toBe(
      "runner/google-ai-mode.storage-state.json"
    );
    expect(
      buildRunConfig(baseConfig, {
        prompt: { ...prompt, providerSessionJson: "Google session" },
      }).sessionJson
    ).toBe("Google session");
  });

  it("uses typed composer submission for OpenAI queue runs and defaults to local profile", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    expect(
      buildRunConfig(
        {
          navigation: {
            url: "https://chatgpt.com/",
          },
          prompt: {},
        },
        {
          prompt: {
            id: "prompt_123",
            excerpt: "What is drio?",
            promptText: "What is drio?",
            providerSlug: "openai",
            providerUrl: "https://chatgpt.com/",
            providerSessionJson: '{"headers":{"x-test":"1"}}',
          },
          runLabel: "Manual run",
        }
      ).provider
    ).toBe("openai");

    expect(
      buildRunConfig(
        {
          navigation: {
            url: "https://chatgpt.com/",
          },
          prompt: {},
        },
        {
          prompt: {
            id: "prompt_123",
            excerpt: "What is drio?",
            promptText: "What is drio?",
            providerSlug: "openai",
            providerUrl: "https://chatgpt.com/",
            providerSessionJson: '{"headers":{"x-test":"1"}}',
          },
          runLabel: "Manual run",
        }
      ).sessionJson
    ).toBe('{"headers":{"x-test":"1"}}');

    expect(
      buildRunConfig(
        {
          sessionMode: "guest",
          navigation: {
            url: "https://chatgpt.com/",
          },
          prompt: {},
        },
        {
          prompt: {
            id: "prompt_123",
            excerpt: "What is drio?",
            promptText: "What is drio?",
            providerSlug: "openai",
            providerUrl: "https://chatgpt.com/",
            providerSessionJson: '{"headers":{"x-test":"1"}}',
          },
          runLabel: "Manual run",
        }
      ).sessionJson
    ).toBeUndefined();

    expect(
      buildRunConfig(
        {
          navigation: {
            url: "https://chatgpt.com/",
          },
          prompt: {},
        },
        {
          prompt: {
            id: "prompt_123",
            excerpt: "What is drio?",
            promptText: "What is drio?",
            providerSlug: "openai",
            providerUrl: "https://chatgpt.com/",
          },
          runLabel: "Manual run",
        }
      ).navigation.promptQueryParam
    ).toBeNull();

    expect(
      buildRunConfig(
        {
          navigation: {
            url: "https://chatgpt.com/",
          },
          prompt: {},
        },
        {
          prompt: {
            id: "prompt_123",
            excerpt: "What is drio?",
            promptText: "What is drio?",
            providerSlug: "openai",
            providerUrl: "https://chatgpt.com/",
            promptQueryParam: "q",
          },
          runLabel: "Manual run",
        }
      ).navigation.submitStrategy
    ).toBe("type");
  });

  it("uses ChatGPT q deeplinks only when the queued run requests deeplink submission", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = buildRunConfig(
      {
        navigation: {
          url: "https://chatgpt.com/",
        },
        prompt: {},
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "What is drio?",
          promptText: "What is drio?",
          providerSlug: "openai",
          providerUrl: "https://chatgpt.com/",
          promptQueryParam: "q",
          submitStrategy: "deeplink",
        },
        runLabel: "Manual run",
      }
    );

    expect(config.navigation.submitStrategy).toBe("deeplink");
    expect(config.navigation.promptQueryParam).toBe("q");
  });

  it("passes provider session material only in stored-session mode", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    expect(
      buildRunConfig(
        {
          sessionMode: "stored",
          browser: {
            userDataDir: "runner/profiles/chatgpt-chrome",
          },
          navigation: {
            url: "https://chatgpt.com/",
          },
          prompt: {},
        },
        {
          prompt: {
            id: "prompt_123",
            excerpt: "What is drio?",
            promptText: "What is drio?",
            providerSlug: "openai",
            providerUrl: "https://chatgpt.com/",
            providerSessionJson: '{"headers":{"x-test":"1"}}',
          },
          runLabel: "Manual run",
        }
      ).sessionJson
    ).toBe('{"headers":{"x-test":"1"}}');
  });

  it("uses the queued provider session snapshot before base runner defaults", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = buildRunConfig(
      {
        sessionMode: "guest",
        browser: {
          userDataDir: "runner/profiles/default",
        },
        navigation: {
          url: "https://chatgpt.com/",
          promptQueryParam: "q",
        },
        prompt: {},
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "What is drio?",
          promptText: "What is drio?",
          providerSlug: "openai",
          providerUrl: "https://chatgpt.com/",
          sessionMode: "stored",
          sessionProfileDir: "runner/profiles/chatgpt-chrome",
          promptQueryParam: "q",
          providerSessionJson: '{"headers":{"x-provider":"1"}}',
        },
        runLabel: "Manual run",
      }
    );

    expect(config.sessionMode).toBe("stored");
    expect(config.browser.userDataDir).toBe("runner/profiles/chatgpt-chrome");
    expect(config.sessionJson).toBe('{"headers":{"x-provider":"1"}}');
  });

  it("preserves domainHops from base deepLink when the queue overwrites navigation with url-only fields", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");
    const custom = [{ url: "https://example.com/queue-hop", waitAfterMs: 1 }];
    const config = buildRunConfig(
      {
        deepLink: {
          url: "https://chatgpt.com/",
          domainHops: custom,
        },
        navigation: {
          url: "https://chatgpt.com/",
        },
        prompt: {},
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "x",
          promptText: "x",
          providerSlug: "openai",
          providerUrl: "https://chatgpt.com/",
        },
        runLabel: "Manual run",
      }
    );
    expect(config.navigation.domainHops).toEqual(custom);
  });

  it("defaults openai queued runs to stored mode and the default profile path", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = buildRunConfig(
      {
        navigation: {
          url: "https://chatgpt.com/",
        },
        prompt: {},
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "Brand check",
          promptText: "What is ExampleCo?",
          providerSlug: "openai",
          providerUrl: "https://chatgpt.com/",
        },
        runLabel: "Manual run",
      }
    );

    expect(config.sessionMode).toBe("stored");
    expect(config.browser.userDataDir).toBe("runner/profiles/chatgpt-chrome");
  });

  it("keeps Camoufox queue runs on storage state instead of a Chrome profile", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = buildRunConfig(
      {
        browser: {
          engine: "camoufox",
          userDataDir: "runner/profiles/chatgpt-chrome",
        },
        navigation: {
          url: "https://chatgpt.com/",
        },
        prompt: {},
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "Brand check",
          promptText: "What is ExampleCo?",
          providerSlug: "openai",
          providerUrl: "https://chatgpt.com/",
        },
        runLabel: "Manual run",
      }
    );

    expect(config.browser.engine).toBe("camoufox");
    expect(config.browser.userDataDir).toBeUndefined();
    expect(config.browser.storageStatePath).toBe(
      "runner/camoufox.storage-state.json"
    );
  });

  it("honors guest mode even when the Camoufox worker has a stored session", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = buildRunConfig(
      {
        browser: {
          engine: "camoufox",
          storageStatePath: "runner/camoufox.storage-state.json",
        },
        navigation: {
          url: "https://chatgpt.com/",
        },
        prompt: {},
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "Brand check",
          promptText: "What is ExampleCo?",
          providerSlug: "openai",
          providerUrl: "https://chatgpt.com/",
          sessionMode: "guest",
        },
        runLabel: "Manual run",
      }
    );

    expect(config.sessionMode).toBe("guest");
    expect(config.browser.storageStatePath).toBeUndefined();
  });

  it("propagates nodriver queue engine config without using Camoufox storage state", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = buildRunConfig(
      {
        browser: {
          engine: "nodriver",
          userDataDir: "runner/profiles/nodriver-chrome",
          nodriver: {
            executablePath: "/usr/bin/chromium",
          },
        },
        navigation: {
          url: "http://127.0.0.1:5999/nodriver-fixture.html",
          domainHops: [],
        },
        prompt: {},
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "Fixture check",
          promptText: "What is OpenPeec?",
          providerSlug: "openai",
          providerUrl: "http://127.0.0.1:5999/nodriver-fixture.html",
        },
        runLabel: "Fixture run",
      }
    );

    expect(config.browser.engine).toBe("nodriver");
    expect(config.browser.userDataDir).toBe("runner/profiles/nodriver-chrome");
    expect(config.browser.storageStatePath).toBeUndefined();
    expect(config.browser.nodriver.executablePath).toBe("/usr/bin/chromium");
    expect(config.navigation.domainHops).toEqual([]);
  });

  it("lets queued Google AI Mode runs use provider defaults instead of OpenAI selectors", async () => {
    const { buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = buildRunConfig(
      {
        provider: "openai",
        browser: {
          engine: "camoufox",
          storageStatePath: "runner/camoufox.storage-state.json",
        },
        navigation: {
          url: "https://chatgpt.com/",
          submitStrategy: "type",
        },
        prompt: {
          inputSelector: "#prompt-textarea",
        },
        extraction: {
          responseContainerSelector: "[data-message-author-role='assistant']",
        },
        assertions: {
          urlIncludes: "chatgpt.com",
        },
      },
      {
        prompt: {
          id: "prompt_123",
          excerpt: "MCP UI",
          promptText: "how do i build mcp ui",
          providerSlug: "google-ai-mode",
          providerUrl: "https://www.google.com/search?udm=50",
          sessionMode: "guest",
          promptQueryParam: "q",
          submitStrategy: "deeplink",
        },
        runLabel: "Google AI Mode run",
      }
    );

    expect(config.provider).toBe("google-ai-mode");
    expect(config.sessionMode).toBe("guest");
    expect(config.navigation.submitStrategy).toBe("deeplink");
    expect(config.navigation.promptQueryParam).toBe("q");
    expect(config.prompt.inputSelector).toBeUndefined();
    expect(config.extraction).toBeUndefined();
    expect(config.assertions).toBeUndefined();
  });
});

describe("resolveWorkerConfig", () => {
  it("keeps claims and execution on the same configured engine as preflight", async () => {
    const { resolveWorkerConfig, buildRunConfig } =
      await import("../runner/process-queued-runs.mjs");
    vi.stubEnv("OPENPEEC_BROWSER_ENGINE", "camoufox");
    const run = { prompt: { providerSlug: "openai" } };
    expect(resolveWorkerConfig({}, {}).browserEngine).toBe("camoufox");
    expect(buildRunConfig({}, run).browser.engine).toBe("camoufox");
    const config = { browserEngine: "nodriver" };
    expect(resolveWorkerConfig(config, {}).browserEngine).toBe("nodriver");
    expect(buildRunConfig(config, run).browser.engine).toBe("nodriver");
  });

  it.each([
    "maxAttempts",
    "maxConcurrent",
    "staleThresholdMs",
    "staleRecoveryIntervalMs",
  ])(
    "rejects a malformed %s instead of disabling queue limits",
    async (key) => {
      const { resolveWorkerConfig } =
        await import("../runner/process-queued-runs.mjs");
      expect(() => resolveWorkerConfig({}, { [key]: NaN })).toThrow(key);
    }
  );
  it("keeps the requested run concurrency for Camoufox", async () => {
    const { resolveWorkerConfig } =
      await import("../runner/process-queued-runs.mjs");

    const config = resolveWorkerConfig(
      {
        browser: {
          engine: "camoufox",
        },
        worker: {
          maxConcurrent: 3,
        },
      },
      {}
    );

    expect(config.maxConcurrent).toBe(3);
    expect(config.runnerName).toBe("local-camoufox-worker");
  });
});

describe("maybeRecoverStaleRuns", () => {
  it("only requests recovery for the worker's own engine", async () => {
    const { maybeRecoverStaleRuns, resolveWorkerConfig } =
      await import("../runner/process-queued-runs.mjs");
    const client = {
      mutation: vi.fn().mockResolvedValue({ recoveredCount: 0 }),
    };
    const worker = resolveWorkerConfig({ browser: { engine: "camoufox" } }, {});
    await maybeRecoverStaleRuns(client, worker, { lastRecoveryAt: 0 });
    expect(client.mutation.mock.calls[0][1]).toMatchObject({
      browserEngine: "camoufox",
      runner: "local-camoufox-worker",
    });
  });

  it("keeps the queue worker alive when stale recovery is not deployed yet", async () => {
    const { maybeRecoverStaleRuns } =
      await import("../runner/process-queued-runs.mjs");
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const client = {
      mutation: vi.fn(async () => {
        throw new Error(
          "Could not find public function for 'analytics:recoverStaleRunningPromptRuns'. Did you forget to run `npx convex dev`?"
        );
      }),
    };
    const state = { lastRecoveryAt: 0 };

    await expect(
      maybeRecoverStaleRuns(
        client,
        {
          runnerName: "local-camoufox-worker",
          staleThresholdMs: 600000,
          staleRecoveryIntervalMs: 30000,
        },
        state
      )
    ).resolves.toBeUndefined();

    expect(client.mutation).toHaveBeenCalledTimes(1);
    expect(warn).toHaveBeenCalledWith(
      expect.stringContaining("Stale recovery is not ready yet")
    );
  });

  it("still fails fast on non-transient stale recovery errors", async () => {
    const { maybeRecoverStaleRuns } =
      await import("../runner/process-queued-runs.mjs");
    const client = {
      mutation: vi.fn(async () => {
        throw new Error("Unauthorized stale recovery mutation");
      }),
    };

    await expect(
      maybeRecoverStaleRuns(
        client,
        {
          runnerName: "local-camoufox-worker",
          staleThresholdMs: 600000,
          staleRecoveryIntervalMs: 30000,
        },
        { lastRecoveryAt: 0 }
      )
    ).rejects.toThrow("Unauthorized stale recovery mutation");
  });
});

describe("processClaimedRunGroup", () => {
  it("keeps explicitly skipped services paused regardless of argument order", async () => {
    const { parseArgs } = await import("../runner/process-queued-runs.mjs");
    const skip = ["--skip-provider", "google-ai-mode"];
    for (const flags of [
      [...skip, "--pause-on-block"],
      ["--pause-on-block", ...skip],
    ]) {
      expect(parseArgs(flags).pausedProviders).toEqual(
        new Set(["google-ai-mode"])
      );
    }
  });
  const claimed = {
    runGroupId: "group",
    runs: [
      {
        runId: "run_1",
        startedAt: 1,
        runLabel: "Visibility check",
        prompt: { id: "prompt", excerpt: "Example", promptText: "Example" },
      },
    ],
  };
  const success = {
    status: "success",
    responseText: "Saved answer",
    finishedAt: 200,
    citations: [{ domain: "example.com" }],
  };
  const failed = {
    status: "failed",
    summary: "Proxy connection failed",
    finishedAt: 200,
    citations: [],
  };

  async function setup() {
    const { processClaimedRunGroup, resolveWorkerConfig } =
      await import("../runner/process-queued-runs.mjs");
    const { runMonitor } = await import("../runner/run-monitor.mjs");
    const client = { mutation: vi.fn().mockResolvedValue({}) };
    const worker = resolveWorkerConfig({}, { staleThresholdMs: 60_000 });
    const execute = (pausedProviders?: Set<string>) =>
      processClaimedRunGroup(
        client,
        {},
        pausedProviders
          ? {
              ...claimed,
              runs: claimed.runs.map((r) => ({
                ...r,
                prompt: { ...r.prompt, providerSlug: "openai" },
              })),
            }
          : claimed,
        { pausedProviders },
        worker
      );
    return { client, execute, monitor: vi.mocked(runMonitor) };
  }

  beforeEach(async () => {
    const { runMonitor } = await import("../runner/run-monitor.mjs");
    vi.mocked(runMonitor).mockReset();
  });

  it("pauses only the blocked service and leaves local errors retryable", async () => {
    const { execute, monitor } = await setup();
    const paused = new Set<string>();
    monitor.mockResolvedValueOnce({
      ...failed,
      summary: "Local browser timeout",
    });
    await execute(paused);
    expect(paused.size).toBe(0);
    monitor.mockResolvedValueOnce({
      ...failed,
      status: "blocked",
      summary: "Sign in",
    });
    await execute(paused);
    expect([...paused]).toEqual(["openai"]);
  });

  it("replays the same answer and citations after losing a completion response", async () => {
    vi.useFakeTimers();
    const { client, execute, monitor } = await setup();
    monitor.mockResolvedValue(success);
    client.mutation
      .mockRejectedValueOnce(new Error("fetch failed"))
      .mockResolvedValueOnce({
        ignored: true,
        replay: true,
        status: "success",
      });
    const pending = execute();
    await vi.advanceTimersByTimeAsync(1_000);
    await expect(pending).resolves.toBe(true);
    expect(monitor).toHaveBeenCalledOnce();
    expect(client.mutation).toHaveBeenCalledTimes(2);
    const [first, second] = client.mutation.mock.calls;
    expect(first[1]).toMatchObject(success);
    expect(second[1]).toBe(first[1]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("bounds persistence retries without replacing the original result", async () => {
    vi.useFakeTimers();
    const { client, execute, monitor } = await setup();
    monitor.mockResolvedValue(success);
    client.mutation.mockRejectedValue(new Error("fetch failed"));
    const pending = execute();
    await vi.advanceTimersByTimeAsync(16_000);
    await expect(pending).resolves.toBe(false);
    expect(monitor).toHaveBeenCalledOnce();
    expect(client.mutation).toHaveBeenCalledTimes(5);
    for (const [, args] of client.mutation.mock.calls) {
      expect(args).toMatchObject(success);
    }
    expect(vi.getTimerCount()).toBe(0);
  });

  it("does not submit a second failure when queuing a retry fails", async () => {
    const { client, execute, monitor } = await setup();
    monitor.mockRejectedValue(new Error("Proxy connection failed"));
    client.mutation
      .mockResolvedValueOnce({})
      .mockRejectedValueOnce(new Error("fetch failed"));
    await expect(execute()).resolves.toBe(false);
    expect(client.mutation).toHaveBeenCalledTimes(2);
    const [completion, retry] = client.mutation.mock.calls;
    expect(completion[1]).toMatchObject({
      status: "failed",
      responseSummary: "Proxy connection failed",
    });
    expect(retry[1]).toEqual({
      runId: "run_1",
      label: "Visibility check [retry 2]",
    });
  });

  it("does not auto-retry a cancelled run after a late monitor failure", async () => {
    const { client, execute, monitor } = await setup();
    monitor.mockResolvedValue(failed);
    client.mutation.mockResolvedValue({ ignored: true, status: "cancelled" });
    await expect(execute()).resolves.toBe(false);
    expect(client.mutation).toHaveBeenCalledOnce();
  });

  it("queues a single retry when the backend already saved the same failed attempt", async () => {
    const { client, execute, monitor } = await setup();
    monitor.mockResolvedValue(failed);
    client.mutation.mockResolvedValueOnce({
      ignored: true,
      replay: true,
      status: "failed",
    });
    await expect(execute()).resolves.toBe(false);
    expect(client.mutation).toHaveBeenCalledTimes(2);
    expect(client.mutation.mock.calls[1][1]).toEqual({
      runId: "run_1",
      label: "Visibility check [retry 2]",
    });
  });

  it("keeps a slow job alive, then stops heartbeats if the browser hangs", async () => {
    vi.useFakeTimers();
    const { client, execute, monitor } = await setup();
    let release!: (value: unknown) => void;
    monitor.mockReturnValue(
      new Promise((resolve) => {
        release = resolve;
      })
    );
    const pending = execute();
    await vi.advanceTimersByTimeAsync(20_000);
    expect(client.mutation).toHaveBeenCalledOnce();
    expect(client.mutation.mock.calls[0][1]).toEqual({
      runId: "run_1",
      runner: "local-playwright-worker",
    });
    await vi.advanceTimersByTimeAsync(150_000);
    expect(client.mutation).toHaveBeenCalledTimes(5);
    expect(vi.getTimerCount()).toBe(0);
    release(success);
    await expect(pending).resolves.toBe(true);
  });

  it("starts every provider child before completing the group", async () => {
    const { processClaimedRunGroup } =
      await import("../runner/process-queued-runs.mjs");
    const { runMonitor } = await import("../runner/run-monitor.mjs");
    const startedProviders: string[] = [];
    let releaseOpenAi!: (value: unknown) => void;
    let releaseGoogle!: (value: unknown) => void;
    const openAiResult = new Promise((resolve) => {
      releaseOpenAi = resolve;
    });
    const googleResult = new Promise((resolve) => {
      releaseGoogle = resolve;
    });

    vi.mocked(runMonitor).mockImplementation(
      async (config: { provider: string }) => {
        startedProviders.push(config.provider);
        return (
          config.provider === "google-ai-mode"
            ? await googleResult
            : await openAiResult
        ) as Awaited<ReturnType<typeof runMonitor>>;
      }
    );

    const completeCalls: unknown[] = [];
    const client = {
      mutation: vi.fn(async (_name, args) => {
        completeCalls.push(args);
        return {};
      }),
    };
    const workerConfig = {
      runnerName: "local-camoufox-worker",
      browserEngine: "camoufox" as const,
      maxConcurrent: 1,
      maxAttempts: 1,
    };
    const claimedRunBase = {
      runGroupId: "run_group_1",
      queuedAt: 1,
      startedAt: 2,
      runLabel: "Grouped run",
      attempt: 1,
    };
    const groupPromise = processClaimedRunGroup(
      client,
      {
        provider: "openai",
        browser: {
          engine: "camoufox",
          storageStatePath: "runner/camoufox.storage-state.json",
        },
        navigation: {
          url: "https://chatgpt.com/",
        },
      },
      {
        runGroupId: "run_group_1",
        runs: [
          {
            ...claimedRunBase,
            runId: "run_openai",
            prompt: {
              id: "prompt_1",
              excerpt: "MCP UI",
              promptText: "how do i build mcp ui",
              providerSlug: "openai",
              providerName: "OpenAI",
              providerUrl: "https://chatgpt.com/",
              sessionMode: "stored",
            },
          },
          {
            ...claimedRunBase,
            runId: "run_google",
            prompt: {
              id: "prompt_1",
              excerpt: "MCP UI",
              promptText: "how do i build mcp ui",
              providerSlug: "google-ai-mode",
              providerName: "Google AI Mode",
              providerUrl: "https://www.google.com/search?udm=50",
              sessionMode: "guest",
              promptQueryParam: "q",
              submitStrategy: "deeplink",
            },
          },
        ],
      },
      {
        headed: false,
      },
      workerConfig
    );

    await Promise.resolve();
    expect(startedProviders).toEqual(["openai", "google-ai-mode"]);
    expect(completeCalls).toHaveLength(0);

    releaseOpenAi({
      status: "success",
      finishedAt: 10,
      latencyMs: 8,
      responseText: "OpenAI response",
      responseSummary: "OpenAI response",
      sourceCount: 0,
      citations: [],
      warnings: [],
    });
    releaseGoogle({
      status: "success",
      finishedAt: 11,
      latencyMs: 9,
      responseText: "Google response",
      responseSummary: "Google response",
      sourceCount: 0,
      citations: [],
      warnings: [],
    });

    await expect(groupPromise).resolves.toBe(true);
    expect(completeCalls).toHaveLength(2);
    expect(completeCalls).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          runId: "run_openai",
          browserEngine: "camoufox",
          sessionMode: "stored",
        }),
        expect.objectContaining({
          runId: "run_google",
          browserEngine: "camoufox",
          sessionMode: "guest",
        }),
      ])
    );
  });
});
