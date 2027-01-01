import { it, expect } from "vitest";
import { mkdtempSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StdioClientTransport } from "@modelcontextprotocol/sdk/client/stdio.js";
import { guide } from "./guidance.mjs";

it("discovers described tools over stdio and saves only the reviewed questions", async () => {
  const root = mkdtempSync(join(tmpdir(), "openpeec-mcp-"));
  const file = join(process.cwd(), "scripts", "openpeec.mjs");
  const client = new Client({ name: "local-test", version: "1" });
  const transport = new StdioClientTransport({
    command: process.execPath,
    args: [file, "mcp"],
    cwd: root,
    env: { HOME: root, USERPROFILE: root },
  });
  try {
    await client.connect(transport);
    const { tools } = await client.listTools();
    expect(tools.length).toBeGreaterThanOrEqual(8);
    expect(tools.every((tool) => tool.description?.length > 20)).toBe(true);
    expect(
      tools
        .filter((tool) => !tool.annotations?.readOnlyHint)
        .map((tool) => tool.name)
    ).toEqual(["openpeec_plan"]);
    const call = async (name, args = {}) => {
      const response = await client.callTool({
        name: "openpeec_" + name,
        arguments: args,
      });
      expect(response.isError, response.content[0].text).toBeFalsy();
      return response.content[0].text;
    };
    expect(await call("guide")).toEqual(guide());
    const domain = "paperkite.example";
    const draft = JSON.parse(
      await call("landscape", {
        domain,
        brand: "Paperkite",
        buyer: "a student",
        task: "organize my notes",
        category: "note taking",
      })
    );
    expect(draft.questions).toHaveLength(25);
    expect(existsSync(join(root, ".openpeec", "growth", domain))).toBe(false);
    expect(JSON.parse(await call("campaigns")).products).toEqual([]);
    draft.questions = draft.questions.slice(0, 2);
    await call("plan", draft);
    const data = JSON.parse(await call("workspace", { domain }));
    expect(data.profile.questions).toEqual(draft.questions);
    expect(data.history).toEqual([]);
    const bad = await client.callTool({
      name: "openpeec_plan",
      arguments: {
        ...draft,
        questions: [{ text: "What is Paperkite?", branded: false }],
      },
    });
    expect(bad.isError).toBe(true);
  } finally {
    await client.close();
    rmSync(root, { recursive: true, force: true });
  }
}, 60000);
