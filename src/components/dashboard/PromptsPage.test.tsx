import type { ReactNode } from "react";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Id } from "../../../convex/_generated/dataModel";

import { TooltipProvider } from "@/components/ui/tooltip";

import { PromptsPage } from "./PromptsPage";

const toast = vi.hoisted(() => ({
  success: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({
  toast,
}));

vi.mock("@/components/ui/dialog", () => ({
  Dialog: ({ children, open }: { children: ReactNode; open: boolean }) =>
    open ? <div data-open={open}>{children}</div> : null,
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

function renderWithTooltipProvider(children: ReactNode) {
  return render(<TooltipProvider>{children}</TooltipProvider>);
}

const promptRow = {
  id: "prompt_1" as Id<"prompts">,
  excerpt: "Best AI visibility tools",
  latestCitationQuality: 81,
  latestRunAt: Date.now(),
  latestRunId: "run_1" as Id<"promptRuns">,
  latestStatus: "success",
  latestResponseSummary: "OpenPeec is cited in the result.",
  latestSourceCount: 3,
  runCount: 2,
  responseCount: 3,
  sourceDiversity: 4,
  topSources: ["docs.openpeec.ai"],
  topEntities: ["OpenPeec"],
  responseDrift: 24,
  sourceVariance: 18,
  active: true,
  entityId: "entity_1" as Id<"trackedEntities">,
  entityName: "OpenPeec",
  promptGroupId: "group_1" as Id<"promptGroups">,
  promptGroupName: "Category discovery",
  intentCategory: "category_discovery" as const,
  sentimentLens: "neutral" as const,
  generatedBy: "manual" as const,
  sourceUrls: [],
};

const promptGroupRows = [
  {
    _id: "group_1" as Id<"promptGroups">,
    name: "Category discovery",
    entityId: "entity_1" as Id<"trackedEntities">,
    active: true,
    intentCategory: "category_discovery" as const,
    sentimentLens: "neutral" as const,
    promptCount: 1,
    activePromptCount: 1,
  },
];

const entityRows = [
  {
    _id: "entity_1" as Id<"trackedEntities">,
    name: "OpenPeec",
    active: true,
  },
];

const providerRows = [
  {
    slug: "openai",
    name: "OpenAI",
    active: true,
  },
  {
    slug: "google-ai-mode",
    name: "Google AI Mode",
    active: true,
  },
];

function defaultProps() {
  return {
    rows: [promptRow],
    promptGroups: promptGroupRows,
    entities: entityRows,
    providers: providerRows,
    selectedPromptId: null,
    onSelectPrompt: vi.fn(),
    onCreatePrompt: vi.fn().mockResolvedValue("prompt_2"),
    onUpdatePrompt: vi.fn().mockResolvedValue("prompt_1"),
    onDeletePrompt: vi.fn().mockResolvedValue("prompt_1"),
    onTriggerSelectedNow: vi.fn().mockResolvedValue({ queuedCount: 1 }),
    onTriggerPromptGroupNow: vi.fn().mockResolvedValue({ queuedCount: 1 }),
    onQueueEntityPromptGeneration: vi.fn().mockResolvedValue("generation_1"),
  };
}

describe("PromptsPage", () => {
  beforeEach(() => {
    toast.success.mockReset();
    toast.error.mockReset();
  });

  it("queues a Camoufox prompt run from the overflow actions menu", async () => {
    const user = userEvent.setup();
    const onSelectPrompt = vi.fn();
    const onTriggerSelectedNow = vi.fn().mockResolvedValue({ queuedCount: 1 });

    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        onSelectPrompt={onSelectPrompt}
        onTriggerSelectedNow={onTriggerSelectedNow}
      />
    );

    await user.click(
      screen.getByRole("button", {
        name: /actions for best ai visibility tools/i,
      })
    );
    await user.click(
      screen.getByRole("menuitem", {
        name: /^run$/i,
      })
    );

    await waitFor(() => {
      expect(onTriggerSelectedNow).toHaveBeenCalledWith({
        promptIds: ["prompt_1"],
        label: "Best AI visibility tools",
        browserEngine: "camoufox",
      });
    });
    expect(toast.success).toHaveBeenCalledWith("Run queued.");
    expect(onSelectPrompt).not.toHaveBeenCalled();
  });

  it("queues advanced provider and engine selections in parallel", async () => {
    const user = userEvent.setup();
    const onTriggerSelectedNow = vi.fn().mockResolvedValue({ queuedCount: 1 });

    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        onTriggerSelectedNow={onTriggerSelectedNow}
      />
    );

    await user.click(
      screen.getByRole("button", {
        name: /actions for best ai visibility tools/i,
      })
    );
    await user.click(screen.getByRole("menuitem", { name: /^advanced$/i }));
    await user.click(screen.getByRole("checkbox", { name: /google ai mode/i }));
    await user.click(screen.getByRole("checkbox", { name: /^nodriver$/i }));
    await user.click(screen.getByRole("button", { name: /^run$/i }));

    await waitFor(() => {
      expect(onTriggerSelectedNow).toHaveBeenCalledTimes(2);
    });
    expect(onTriggerSelectedNow).toHaveBeenNthCalledWith(1, {
      promptIds: ["prompt_1"],
      label: "Best AI visibility tools",
      browserEngine: "camoufox",
      providerSlugs: ["openai"],
    });
    expect(onTriggerSelectedNow).toHaveBeenNthCalledWith(2, {
      promptIds: ["prompt_1"],
      label: "Best AI visibility tools",
      browserEngine: "nodriver",
      providerSlugs: ["openai"],
    });
    expect(toast.success).toHaveBeenCalledWith("Queued 2 runs.");
  });

  it("opens prompt detail from full row click and keyboard activation", async () => {
    const user = userEvent.setup();
    const onSelectPrompt = vi.fn();

    renderWithTooltipProvider(
      <PromptsPage {...defaultProps()} onSelectPrompt={onSelectPrompt} />
    );

    const row = screen.getByRole("row", {
      name: /open prompt details for best ai visibility tools/i,
    });

    await user.click(row);
    expect(onSelectPrompt).toHaveBeenLastCalledWith("prompt_1");

    onSelectPrompt.mockClear();
    row.focus();
    await user.keyboard("{Enter}");
    expect(onSelectPrompt).toHaveBeenLastCalledWith("prompt_1");

    onSelectPrompt.mockClear();
    await user.keyboard(" ");
    expect(onSelectPrompt).toHaveBeenLastCalledWith("prompt_1");
  });

  it("renders prompts as atomic data-table rows without provider or latest-run details", () => {
    renderWithTooltipProvider(<PromptsPage {...defaultProps()} />);

    expect(screen.getByRole("columnheader", { name: /runs/i })).toBeTruthy();
    expect(screen.getByText("Best AI visibility tools")).toBeTruthy();
    expect(screen.getByRole("cell", { name: "2" })).toBeTruthy();
    expect(screen.getByText("Active")).toBeTruthy();
    expect(screen.getAllByText("Category discovery").length).toBeGreaterThan(0);
    expect(screen.getByText("Neutral")).toBeTruthy();

    expect(
      screen.queryByRole("columnheader", { name: "Providers" })
    ).toBeNull();
    expect(screen.queryByText("OpenAI")).toBeNull();
    expect(screen.queryByRole("heading", { name: "Prompts" })).toBeNull();
    expect(screen.queryByText("Latest")).toBeNull();
    expect(screen.queryByText("OpenPeec is cited in the result.")).toBeNull();
    expect(screen.queryByText("Success")).toBeNull();
  });

  it("shows a single list for unassigned prompts and drops hidden selections", async () => {
    const user = userEvent.setup();
    const row = {
      ...promptRow,
      entityId: undefined,
      entityName: undefined,
      promptGroupId: undefined,
      promptGroupName: undefined,
    };
    const props = defaultProps();
    const { rerender } = renderWithTooltipProvider(
      <PromptsPage
        {...props}
        rows={[
          row,
          { ...row, id: "prompt_2" as Id<"prompts">, excerpt: "Other tools" },
        ]}
        promptGroups={[]}
      />
    );
    expect(screen.queryByText("Unassigned entity")).toBeNull();
    expect(screen.queryByText("Ungrouped prompts")).toBeNull();
    await user.click(
      screen.getByRole("checkbox", { name: "Select all visible prompts" })
    );
    expect(screen.getByText("2 selected")).toBeTruthy();
    rerender(
      <TooltipProvider>
        <PromptsPage
          {...props}
          rows={[row]}
          promptGroups={[]}
          searchValue="Best"
        />
      </TooltipProvider>
    );
    expect(screen.getByText("1 selected")).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Run selected" }));
    expect(props.onTriggerSelectedNow).toHaveBeenCalledWith(
      expect.objectContaining({ promptIds: [row.id] })
    );
    await user.click(screen.getByRole("button", { name: "Clear selection" }));
    expect(screen.queryByText("1 selected")).toBeNull();
  });

  it("searches group names and provides a way to clear an empty search", async () => {
    const user = userEvent.setup();
    const onSearchValue = vi.fn();
    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        searchValue="missing"
        onSearchValue={onSearchValue}
      />
    );
    await user.click(screen.getByRole("button", { name: "Groups" }));
    expect(
      screen.getByText("No prompt groups match the current filters.")
    ).toBeTruthy();
    await user.click(
      screen.getByRole("button", { name: "Clear search and filters" })
    );
    expect(onSearchValue).toHaveBeenCalledWith("");
  });

  it("filters prompts from the shared checkbox filter panel", async () => {
    const user = userEvent.setup();

    renderWithTooltipProvider(<PromptsPage {...defaultProps()} />);

    await user.click(screen.getByRole("button", { name: /filter prompts/i }));
    expect(screen.getByRole("button", { name: /intent.*all/i })).toBeTruthy();

    await user.click(screen.getByRole("checkbox", { name: /alternative/i }));

    expect(
      screen.getByText("No prompts match the current filters.")
    ).toBeTruthy();
  });

  it("groups prompt rows by entity and prompt group", () => {
    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        rows={[
          promptRow,
          {
            ...promptRow,
            id: "prompt_2" as Id<"prompts">,
            excerpt: "OpenPeec alternatives",
            promptGroupId: "group_2" as Id<"promptGroups">,
            promptGroupName: "Alternative research",
            intentCategory: "alternative",
          },
        ]}
        promptGroups={[
          ...promptGroupRows,
          {
            _id: "group_2" as Id<"promptGroups">,
            name: "Alternative research",
            entityId: "entity_1" as Id<"trackedEntities">,
            active: true,
            intentCategory: "alternative",
            sentimentLens: "neutral",
            promptCount: 1,
            activePromptCount: 1,
          },
        ]}
      />
    );

    expect(
      screen.getByRole("button", { name: /openpeec.*2 prompts.*2 groups/i })
    ).toBeTruthy();
    expect(
      screen.getByRole("row", { name: /category discovery.*1 prompt/i })
    ).toBeTruthy();
    expect(
      screen.getByRole("row", { name: /alternative research.*1 prompt/i })
    ).toBeTruthy();
  });

  it("selects and deletes all prompts for an entity group", async () => {
    const user = userEvent.setup();
    const onDeletePrompt = vi.fn().mockResolvedValue("prompt_1");

    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        rows={[
          promptRow,
          {
            ...promptRow,
            id: "prompt_2" as Id<"prompts">,
            excerpt: "OpenPeec alternatives",
            promptGroupId: "group_2" as Id<"promptGroups">,
            promptGroupName: "Alternative research",
            intentCategory: "alternative",
          },
        ]}
        onDeletePrompt={onDeletePrompt}
      />
    );

    await user.click(
      screen.getByRole("checkbox", {
        name: /select all prompts for openpeec/i,
      })
    );
    expect(screen.getByText("2 selected")).toBeTruthy();

    await user.click(screen.getByRole("button", { name: /delete selected/i }));
    await user.click(
      screen.getByRole("button", { name: /^delete selected$/i })
    );

    await waitFor(() => {
      expect(onDeletePrompt).toHaveBeenCalledWith({ id: "prompt_1" });
      expect(onDeletePrompt).toHaveBeenCalledWith({ id: "prompt_2" });
    });
    expect(toast.success).toHaveBeenCalledWith("Deleted 2 prompts.");
  });

  it("creates a prompt with only text", async () => {
    const user = userEvent.setup();
    const onCreatePrompt = vi.fn().mockResolvedValue("prompt_2");

    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        rows={[]}
        createOpen
        onCreatePrompt={onCreatePrompt}
      />
    );

    await user.type(
      screen.getByPlaceholderText(
        /ask about your brand, product, or category/i
      ),
      "How visible is OpenPeec in AI search?"
    );
    await user.click(screen.getByRole("button", { name: /^create prompt$/i }));

    await waitFor(() => {
      expect(onCreatePrompt).toHaveBeenCalledWith(
        expect.objectContaining({
          promptText: "How visible is OpenPeec in AI search?",
          intentCategory: "uncategorized",
          sentimentLens: "neutral",
          generatedBy: "manual",
          active: true,
        })
      );
    });
  });

  it("uses entity context and its groups when creating prompts", async () => {
    const user = userEvent.setup();
    const onCreatePrompt = vi.fn().mockResolvedValue("prompt_2");

    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        rows={[]}
        createOpen
        contextEntityId={"entity_1" as Id<"trackedEntities">}
        onCreatePrompt={onCreatePrompt}
      />
    );

    expect(
      screen.getByRole("combobox", { name: /^entity$/i }).textContent
    ).toContain("OpenPeec");

    await user.click(screen.getByRole("combobox", { name: /prompt group/i }));
    await user.click(
      await screen.findByRole("option", { name: /category discovery/i })
    );
    await user.type(
      screen.getByPlaceholderText(
        /ask about your brand, product, or category/i
      ),
      "How does OpenPeec compare with alternatives?"
    );
    await user.click(screen.getByRole("button", { name: /^create prompt$/i }));

    await waitFor(() => {
      expect(onCreatePrompt).toHaveBeenCalledWith(
        expect.objectContaining({
          promptText: "How does OpenPeec compare with alternatives?",
          entityId: "entity_1",
          promptGroupId: "group_1",
        })
      );
    });
  });

  it("runs a prompt group from grouped view", async () => {
    const user = userEvent.setup();
    const onTriggerPromptGroupNow = vi.fn().mockResolvedValue({
      queuedCount: 2,
    });

    renderWithTooltipProvider(
      <PromptsPage
        {...defaultProps()}
        onTriggerPromptGroupNow={onTriggerPromptGroupNow}
      />
    );

    await user.click(screen.getByRole("button", { name: /^groups$/i }));
    await user.click(
      screen.getByRole("button", { name: /run category discovery/i })
    );

    await waitFor(() => {
      expect(onTriggerPromptGroupNow).toHaveBeenCalledWith({
        promptGroupId: "group_1",
        label: "Category discovery",
        browserEngine: "camoufox",
      });
    });
    expect(toast.success).toHaveBeenCalledWith("Queued 2 runs.");
  });
});
