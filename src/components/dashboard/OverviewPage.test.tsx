import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";

import { TooltipProvider } from "@/components/ui/tooltip";
import { OverviewPage } from "./OverviewPage";

const emptyProps = {
  loading: false,
  hasData: false,
  kpis: [],
  trend: [],
  overview: undefined,
  sources: [],
  recentRuns: [],
};

describe("OverviewPage", () => {
  it("shows failed providers and counts mentions against captured answers", () => {
    render(
      <TooltipProvider>
        <OverviewPage
          {...emptyProps}
          hasData
          overview={{
            promptComparison: [],
            providerComparison: [
              {
                provider: "No answers",
                attempts: 5,
                runCount: 0,
                blocked: 4,
                failed: 1,
              },
              {
                provider: "Successful",
                attempts: 2,
                runCount: 2,
                blocked: 0,
                failed: 0,
                citationQuality: 87,
              },
            ],
            entityLeaderboard: [
              {
                name: "OpenPeec",
                kind: "brand",
                mentionCount: 3,
                responseCount: 1,
              },
            ],
          }}
        />
      </TooltipProvider>
    );
    expect(screen.getByText("0 / 5")).toBeTruthy();
    expect(screen.getByText("OpenPeec")).toBeTruthy();
    expect(screen.getByText("1 / 2")).toBeTruthy();
  });

  it("moves from prompt setup to tracking as soon as the first run queues", async () => {
    const user = userEvent.setup();
    const props = {
      ...emptyProps,
      onOpenPrompts: vi.fn(),
      onOpenRuns: vi.fn(),
    };
    const { rerender } = render(<OverviewPage {...props} />);
    await user.click(screen.getByRole("button", { name: "Open prompts" }));
    expect(props.onOpenPrompts).toHaveBeenCalledOnce();

    rerender(<OverviewPage {...props} activeRunCount={2} />);
    expect(
      screen.getByText(/2 provider runs are queued or running/)
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Track runs" }));
    expect(props.onOpenRuns).toHaveBeenCalledWith();
  });

  it("links to failed and blocked provider runs from recent results", async () => {
    const user = userEvent.setup();
    const onOpenRuns = vi.fn();
    render(
      <TooltipProvider>
        <OverviewPage
          {...emptyProps}
          hasData
          onOpenRuns={onOpenRuns}
          recentRuns={[
            {
              id: "run_1",
              promptExcerpt: "Test",
              providerName: "Mistral",
              status: "failed",
              startedAt: Date.now(),
              citationCount: 0,
            },
          ]}
        />
      </TooltipProvider>
    );
    await user.click(
      screen.getByRole("button", { name: "Review failed or blocked" })
    );
    expect(onOpenRuns).toHaveBeenCalledWith(["failed", "blocked"]);
  });
});
