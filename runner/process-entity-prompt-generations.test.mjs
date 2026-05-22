import { describe, expect, it } from "vitest";

import {
  isTransientConvexError,
  parseChatCompletionContent,
} from "./process-entity-prompt-generations.mjs";

describe("isTransientConvexError", () => {
  it("retries Convex function execution timeouts", () => {
    expect(
      isTransientConvexError(
        new Error(
          "[Request ID: test] Server Error\nFunction execution timed out (maximum duration: 1s)"
        )
      )
    ).toBe(true);
  });

  it("does not retry unrelated validation errors", () => {
    expect(
      isTransientConvexError(new Error("Expected id, received undefined"))
    ).toBe(false);
  });

  it("does not retry generic Convex server errors", () => {
    expect(
      isTransientConvexError(
        new Error("[Request ID: test] Server Error\nInvariant failed")
      )
    ).toBe(false);
  });
});

describe("parseChatCompletionContent", () => {
  it("parses non-streaming chat completion content", () => {
    expect(
      parseChatCompletionContent(
        JSON.stringify({
          choices: [{ message: { content: '{"groups":[]}' } }],
        }),
        "application/json"
      )
    ).toBe('{"groups":[]}');
  });

  it("parses streamed chat completion content and ignores keepalives", () => {
    const body = [
      ": keep-alive\n\n",
      `data: ${JSON.stringify({
        choices: [{ delta: { content: '{"groups":' } }],
      })}\n\n`,
      `data: ${JSON.stringify({
        choices: [{ delta: { content: "[]}" } }],
      })}\n\n`,
      "data: [DONE]\n\n",
    ].join("");

    expect(parseChatCompletionContent(body, "text/event-stream")).toBe(
      '{"groups":[]}'
    );
  });
});
