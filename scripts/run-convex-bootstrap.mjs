#!/usr/bin/env node
/**
 * Docker Compose helper: waits until local Convex HTTP and application
 * functions are ready before queue workers start.
 */

import process from "node:process";

import { ConvexHttpClient } from "convex/browser";

import { api } from "../convex/_generated/api.js";

const convexUrl = process.env.VITE_CONVEX_URL?.trim() || "http://backend:3212";

const deadlineMsRaw = Number.parseInt(
  process.env.OPENPEEC_CONVEX_BOOTSTRAP_TIMEOUT_MS ?? "180000",
  10
);
const deadlineMs = Number.isFinite(deadlineMsRaw) ? deadlineMsRaw : 180000;

async function convexReachable() {
  try {
    const res = await fetch(convexUrl, {
      method: "GET",
      signal: AbortSignal.timeout(2500),
    });
    return res.ok || res.status >= 400;
  } catch {
    return false;
  }
}

async function analyticsApiReady(client) {
  try {
    await client.query(api.analytics.getQueueStatus, {});
    return true;
  } catch {
    return false;
  }
}

async function main() {
  const started = Date.now();
  const client = new ConvexHttpClient(convexUrl);

  while (Date.now() - started < deadlineMs) {
    // eslint-disable-next-line no-await-in-loop
    if (!(await convexReachable())) {
      await new Promise((resolve) => {
        setTimeout(resolve, 2000);
      });
      continue;
    }

    // eslint-disable-next-line no-await-in-loop
    if (!(await analyticsApiReady(client))) {
      await new Promise((resolve) => {
        setTimeout(resolve, 2000);
      });
      continue;
    }

    console.log("[convex-bootstrap] Convex API ready.");
    process.exitCode = 0;
    return;
  }

  console.error("[convex-bootstrap] Timed out waiting for Convex.");
  process.exitCode = 1;
}

await main();
