import { randomUUID } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

// A worker can start while a sign-in window is saving its cookies.
export async function saveStorageState(context, destination) {
  const state = await context.storageState();
  const temporary = destination + "." + randomUUID();
  await fs.mkdir(path.dirname(destination), { recursive: true });
  try {
    await fs.writeFile(temporary, JSON.stringify(state), { mode: 0o600 });
    await fs.rename(temporary, destination);
  } finally {
    await fs.rm(temporary, { force: true });
  }
}
