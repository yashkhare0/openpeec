import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "../../../convex/_generated/dataModel";

import { EntityDetailPage, type EntityPromptRow } from "./EntityDetailPage";
import type { EntityRow } from "./EntitiesPage";

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <div>{children}</div> : null,
  DialogContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogDescription: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogFooter: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogHeader: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  DialogTitle: ({ children }: { children: ReactNode }) => <div>{children}</div>,
}));

const entity: EntityRow = {
  _id: "entity_1" as Id<"trackedEntities">,
  name: "drio",
  slug: "drio",
  kind: "brand",
  aliases: ["getdrio"],
  ownedDomains: ["getdrio.com"],
  active: true,
  promptCount: 0,
  promptGroupCount: 11,
  runCount: 0,
  responseCount: 0,
  mentionedResponseCount: 0,
  mentionCount: 0,
  citationCount: 0,
  ownedCitationCount: 0,
};

const prompt: EntityPromptRow = {
  id: "prompt_1" as Id<"prompts">,
  excerpt: "Best AI visibility tools for mid-market teams",
  runCount: 2,
  responseCount: 2,
  sourceDiversity: 3,
  topEntities: ["drio", "OpenPeec"],
  topSources: ["docs.openpeec.ai", "getdrio.com"],
  active: true,
  promptGroupName: "Category discovery",
  intentCategory: "category_discovery",
  sentimentLens: "neutral",
  audience: "Marketing leaders",
  topic: "AI visibility",
  priority: "high",
  generatedBy: "codex",
  latestRunAt: Date.now(),
  latestResponseSummary: "drio appears as an AI visibility tracking option.",
  latestVisibility: 42,
  latestCitationQuality: 81,
  responseDrift: 18,
  sourceVariance: 24,
};

describe("EntityDetailPage", () => {
  beforeEach(() => {
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it("edits tracked entity metadata from the detail header", async () => {
    const user = userEvent.setup();
    const onUpdateEntity = vi.fn().mockResolvedValue("entity_1");

    render(
      <EntityDetailPage
        entity={entity}
        mentions={[]}
        onUpdateEntity={onUpdateEntity}
      />
    );

    await user.click(screen.getByRole("button", { name: /edit drio/i }));

    await user.clear(screen.getByLabelText(/^name$/i));
    await user.type(screen.getByLabelText(/^name$/i), "Drio AI");
    await user.clear(screen.getByLabelText(/owned domains/i));
    await user.type(
      screen.getByLabelText(/owned domains/i),
      "getdrio.com, app.getdrio.com"
    );
    await user.clear(screen.getByLabelText(/aliases/i));
    await user.type(screen.getByLabelText(/aliases/i), "drio, getdrio");
    await user.click(screen.getByRole("button", { name: /save changes/i }));

    await waitFor(() => {
      expect(onUpdateEntity).toHaveBeenCalledWith({
        id: "entity_1",
        name: "Drio AI",
        kind: "brand",
        aliases: ["drio", "getdrio"],
        ownedDomains: ["getdrio.com", "app.getdrio.com"],
        active: true,
      });
    });
    expect(toast.success).toHaveBeenCalledWith("Entity updated.");
  });

  it("shows entity prompt intelligence and opens prompt details", async () => {
    const user = userEvent.setup();
    const onOpenPrompt = vi.fn();

    render(
      <EntityDetailPage
        entity={{
          ...entity,
          promptCount: 1,
          responseCount: 10,
          averageVisibility: 75,
          mentionedResponseCount: 2,
          ownedCitationCount: 0,
          aliases: ["getdrio", "getdrio.com"],
        }}
        mentions={[]}
        prompts={[prompt]}
        onOpenPrompt={onOpenPrompt}
      />
    );

    expect(screen.getAllByText("Prompts").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Active").length).toBeGreaterThan(0);
    expect(screen.getByText("1 / 1")).toBeTruthy();
    expect(screen.getByText("Low answer depth")).toBeTruthy();
    expect(
      screen.getByText("Responses mentioning this entity").parentElement
        ?.textContent
    ).toContain("2");
    expect(
      screen.getByText("Owned citations").parentElement?.textContent
    ).toContain("0");
    expect(screen.getByText("getdrio, getdrio.com")).toBeTruthy();
    expect(screen.queryByText("Visibility")).toBeNull();
    expect(
      screen.getAllByText("Best AI visibility tools for mid-market teams")
        .length
    ).toBeGreaterThan(0);
    expect(screen.getByText("Category discovery")).toBeTruthy();

    await user.click(
      screen.getByRole("row", {
        name: /open prompt details for best ai visibility tools/i,
      })
    );

    expect(onOpenPrompt).toHaveBeenCalledWith("prompt_1");
  });
});
