import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { descriptions, guide } from "./guidance.mjs";
import { execute } from "./workspace.mjs";

const domain = z
  .string()
  .describe(
    "Product hostname, e.g. example.com. Use the same domain across measurements."
  );
const at = z
  .string()
  .optional()
  .describe("Saved measurement label. Defaults to the latest.");
const fields = {
  brand: z
    .string()
    .optional()
    .describe("Product name to exclude from unaided questions."),
  buyer: z
    .string()
    .optional()
    .describe('Role as a noun phrase, e.g. "a solo founder".'),
  task: z
    .string()
    .trim()
    .min(1)
    .describe(
      'Buyer goal beginning with a verb, e.g. "record a demo". Leave out brand names.'
    ),
  constraint: z
    .string()
    .optional()
    .describe(
      'A real constraint in the buyer’s voice, e.g. "I have no microphone".'
    ),
  category: z
    .string()
    .optional()
    .describe(
      'Optional category such as "screen recording". Adds five category questions.'
    ),
  aliases: z
    .array(z.string())
    .optional()
    .describe("Other names for this product to exclude from discovery."),
  market: z.string().optional().describe("Market or locale for this plan."),
};
const question = z.object({
  text: z.string().min(1),
  branded: z
    .boolean()
    .describe("True for a recognition check that mentions the product."),
  words: z.string().optional(),
  intent: z.string().optional(),
});

export async function serve() {
  const server = new McpServer(
    { name: "openpeec", version: "1.0.0" },
    {
      instructions:
        "Begin with openpeec_guide. Draft a buyer landscape, review the questions, then save only the reviewed plan. These local tools never send prompts or publish content.",
    }
  );
  function register(command, inputSchema, action) {
    const readOnlyHint = command !== "plan";
    server.registerTool(
      "openpeec_" + command,
      {
        description: descriptions[command],
        inputSchema,
        annotations: {
          readOnlyHint,
          destructiveHint: !readOnlyHint,
          openWorldHint: false,
        },
      },
      async (args) => {
        try {
          const data = await action(args);
          return {
            content: [
              {
                type: "text",
                text: typeof data === "string" ? data : JSON.stringify(data),
              },
            ],
          };
        } catch (error) {
          return {
            isError: true,
            content: [{ type: "text", text: error.message }],
          };
        }
      }
    );
  }
  register("guide", {}, guide);
  register(
    "landscape",
    {
      domain,
      ...fields,
      includeBranded: z
        .boolean()
        .optional()
        .describe(
          "Opt into five extra recognition checks. Default is discovery only."
        ),
    },
    ({ domain, ...profile }) => execute("landscape", { domain, profile })
  );
  register(
    "plan",
    {
      domain,
      questions: z
        .array(question)
        .min(1)
        .max(50)
        .describe(
          "Exact reviewed questions from openpeec_landscape. Saving replaces the current list."
        ),
      ...fields,
    },
    ({ domain, ...profile }) => execute("plan", { domain, profile })
  );
  register("campaigns", {}, () => execute("campaigns"));
  for (const command of ["workspace", "competitors", "opportunities"]) {
    register(command, { domain, at }, (args) => execute(command, args));
  }
  register(
    "evidence",
    {
      domain,
      at,
      id: z.string().describe("Run ID of a captured answer in the workspace."),
    },
    (args) => execute("evidence", args)
  );
  await server.connect(new StdioServerTransport());
}
