import { spawn } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

import { firefox } from "playwright";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const RUNNER_DIR = path.dirname(__dirname);
const CAMOUFOX_SERVER_SCRIPT = path.join(RUNNER_DIR, "camoufox-server.py");

const CAMOUFOX_OPTION_ALIASES = {
  blockImages: "block_images",
  blockWebrtc: "block_webrtc",
  blockWebgl: "block_webgl",
  customFontsOnly: "custom_fonts_only",
  disableCoop: "disable_coop",
  enableCache: "enable_cache",
  executablePath: "executable_path",
  ffVersion: "ff_version",
  firefoxUserPrefs: "firefox_user_prefs",
  iKnowWhatImDoing: "i_know_what_im_doing",
  mainWorldEval: "main_world_eval",
  virtualDisplay: "virtual_display",
  webglConfig: "webgl_config",
};

async function stopServer(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode !== null)
    return;
  // On Windows SIGTERM kills only the Python launcher. Its Playwright
  // server and browsers keep running and hold the worker's pipes open.
  if (process.platform === "win32") {
    const kill = spawn(
      "taskkill.exe",
      ["/PID", String(child.pid), "/T", "/F"],
      {
        windowsHide: true,
        stdio: "ignore",
        timeout: 5000,
      }
    );
    const code = await new Promise((resolve) => {
      kill.once("error", () => resolve(-1));
      kill.once("exit", resolve);
    });
    if (code === 0 || child.exitCode !== null) return;
    console.warn("[camoufox] Could not stop the browser process tree.");
  }
  await new Promise((resolve) => {
    const timeout = setTimeout(() => {
      child.kill("SIGKILL");
      resolve();
    }, 3000);
    child.once("exit", () => {
      clearTimeout(timeout);
      resolve();
    });
    child.kill("SIGTERM");
  });
}

function resolveAddonPaths(addons) {
  if (!Array.isArray(addons)) {
    return addons;
  }
  const resolved = [];
  for (const entry of addons) {
    if (typeof entry !== "string" || entry.length === 0) {
      continue;
    }
    const absolute = path.isAbsolute(entry)
      ? entry
      : path.resolve(process.cwd(), entry);
    if (!fs.existsSync(absolute)) {
      console.warn(
        `[camoufox] addon not found at ${absolute}; skipping. Run \`pnpm runner:install-buster\` to fetch it.`
      );
      continue;
    }
    resolved.push(absolute);
  }
  return resolved;
}

function normalizeCamoufoxOptions(rawOptions = {}) {
  const options = {};
  for (const [key, value] of Object.entries(rawOptions)) {
    if (
      key === "python" ||
      key === "startupTimeoutMs" ||
      value === undefined ||
      value === null
    ) {
      continue;
    }
    const normalizedKey = CAMOUFOX_OPTION_ALIASES[key] ?? key;
    options[normalizedKey] =
      normalizedKey === "addons" ? resolveAddonPaths(value) : value;
  }
  return options;
}

function homeDir() {
  return process.env.HOME ?? process.env.USERPROFILE ?? null;
}

function venvPythonPath(venvDir) {
  return process.platform === "win32"
    ? path.join(venvDir, "Scripts", "python.exe")
    : path.join(venvDir, "bin", "python");
}

export function resolveCamoufoxPython(browserOptions = {}) {
  const home = homeDir();
  const projectCamoufoxPython = venvPythonPath(
    path.join(RUNNER_DIR, ".venv-camoufox")
  );
  const localPython312 = home ? path.join(home, ".local/bin/python3.12") : null;
  const bundledCodexPython = home
    ? path.join(
        home,
        ".cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3"
      )
    : null;
  const systemPython = process.platform === "win32" ? "python" : "python3";
  return (
    browserOptions.camoufox?.python ??
    process.env.CAMOUFOX_PYTHON ??
    (fs.existsSync(projectCamoufoxPython) ? projectCamoufoxPython : null) ??
    (localPython312 && fs.existsSync(localPython312) ? localPython312 : null) ??
    process.env.PYTHON ??
    (bundledCodexPython && fs.existsSync(bundledCodexPython)
      ? bundledCodexPython
      : null) ??
    systemPython
  );
}

function collectProcessOutput(child, timeoutMs = 60000) {
  return new Promise((resolve, reject) => {
    let stdout = "";
    let stderr = "";
    const timeout = setTimeout(() => {
      child.kill("SIGTERM");
      reject(new Error(`Local Camoufox check timed out after ${timeoutMs}ms`));
    }, timeoutMs);

    child.stdout?.on("data", (chunk) => {
      stdout += chunk.toString();
    });
    child.stderr?.on("data", (chunk) => {
      stderr += chunk.toString();
    });
    child.on("error", (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    child.on("exit", (code) => {
      clearTimeout(timeout);
      resolve({ code, stdout, stderr });
    });
  });
}

// The worker and each job verify the same installation. Cache only the
// binary check. Session material and provider access are checked per job.
let binaryCheck;
export async function getCamoufoxPreflight(browserOptions = {}) {
  const python = resolveCamoufoxPython(browserOptions);
  if (binaryCheck?.python === python && binaryCheck.expires > Date.now())
    return binaryCheck.promise;
  const entry = {
    python,
    expires: Date.now() + 120000,
    promise: checkBinary(python),
  };
  binaryCheck = entry;
  const result = await entry.promise;
  if (!result.ok && binaryCheck === entry) binaryCheck = undefined;
  return result;
}

async function checkBinary(python) {
  const child = spawn(python, [CAMOUFOX_SERVER_SCRIPT, "--check"], {
    env: process.env,
    stdio: ["ignore", "pipe", "pipe"],
  });

  try {
    const result = await collectProcessOutput(child);
    if (result.code === 0) {
      return {
        ok: true,
        status: "success",
        details: result.stdout.trim(),
      };
    }
    return {
      ok: false,
      status: "failed",
      reason:
        result.stderr.trim() ||
        result.stdout.trim() ||
        "Camoufox is not installed or its browser binaries are not ready.",
    };
  } catch (error) {
    return {
      ok: false,
      status: "failed",
      reason:
        error instanceof Error ? error.message : "Camoufox preflight failed.",
    };
  }
}

async function startCamoufoxServer(browserOptions = {}, headed = false) {
  const python = resolveCamoufoxPython(browserOptions);
  const headless = headed ? false : browserOptions.headless;
  const launchConfig = {
    ...normalizeCamoufoxOptions(browserOptions.camoufox),
    headless,
  };
  const configB64 = Buffer.from(JSON.stringify(launchConfig)).toString(
    "base64"
  );
  const child = spawn(python, [CAMOUFOX_SERVER_SCRIPT], {
    env: {
      ...process.env,
      OPENPEEC_CAMOUFOX_CONFIG_B64: configB64,
    },
    stdio: ["ignore", "pipe", "pipe"],
  });

  let output = "";
  let stderr = "";
  let settled = false;

  const ready = new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      if (settled) {
        return;
      }
      settled = true;
      void stopServer(child);
      reject(
        new Error(
          `Timed out waiting for Camoufox websocket endpoint. ${stderr || output}`.trim()
        )
      );
    }, browserOptions.camoufox?.startupTimeoutMs ?? 120000);

    child.stdout?.on("data", (chunk) => {
      if (settled) return;
      output += chunk.toString();
      const match = output.match(/ws:\/\/[^\s\x1b]+/);
      if (!match || settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      resolve(match[0]);
    });
    child.stderr?.on("data", (chunk) => {
      if (!settled) stderr += chunk.toString();
    });
    child.on("error", (error) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      reject(error);
    });
    child.on("exit", (code) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(timeout);
      reject(
        new Error(
          `Camoufox server exited before it was ready (code ${code}). ${stderr || output}`.trim()
        )
      );
    });
  });

  const wsEndpoint = await ready;
  return {
    wsEndpoint,
    close: () => stopServer(child),
  };
}

export async function launchCamoufoxBrowserContext({
  browserOptions,
  contextOptions,
  persistentProfileDir,
  headed,
}) {
  const warnings = [];
  if (persistentProfileDir) {
    warnings.push(
      "Camoufox runner uses Playwright storageState instead of a persistent Chrome userDataDir."
    );
  }
  const server = await startCamoufoxServer(browserOptions, headed);
  let browser = null;
  try {
    browser = await firefox.connect(server.wsEndpoint, { timeout: 30_000 });
    const context = await browser.newContext(contextOptions);
    return {
      browser,
      context,
      warnings,
      async close() {
        await context.close().catch(() => {});
        await browser.close().catch(() => {});
        await server.close();
      },
    };
  } catch (error) {
    await browser?.close().catch(() => {});
    await server.close();
    throw error;
  }
}
