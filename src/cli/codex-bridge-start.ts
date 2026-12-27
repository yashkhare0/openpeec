import {
  getLocalCodexBridgeConfig,
  startLocalCodexBridge,
} from "../lib/codex-bridge";
import { existsSync } from "node:fs";

async function main() {
  for (const file of [".env.local", ".env"]) {
    if (existsSync(file)) process.loadEnvFile(file);
  }
  const config = getLocalCodexBridgeConfig();
  if (process.argv.includes("--if-needed")) {
    const url = new URL(
      process.env.AI_BASE_URL || `http://127.0.0.1:${config.bridgePort}/v1`
    );
    if (
      !["localhost", "127.0.0.1"].includes(url.hostname) ||
      url.port !== config.bridgePort
    )
      return;
    const health = await fetch(new URL("/health", url), {
      signal: AbortSignal.timeout(3000),
    }).catch(() => null);
    if (health?.ok) return;
    if (!existsSync(config.codexAuthPath)) {
      console.warn(
        "Sign in with codex and run pnpm codex:bridge:start to enable analysis."
      );
      return;
    }
  }
  await startLocalCodexBridge(config);
}

main().catch((error) => {
  console.error(error instanceof Error ? error.message : String(error));
  if (!process.argv.includes("--if-needed")) process.exitCode = 1;
});
