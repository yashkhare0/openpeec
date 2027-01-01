import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { ComponentProps } from "react";
import { describe, expect, it, vi } from "vitest";

import type { Id } from "../../../convex/_generated/dataModel";

import { TooltipProvider } from "@/components/ui/tooltip";
import { ProvidersPage } from "./ProvidersPage";

type ProvidersPageProps = ComponentProps<typeof ProvidersPage>;

const providers: ProvidersPageProps["providers"] = [
  {
    _id: "provider_google_ai_mode" as Id<"providers">,
    slug: "google-ai-mode",
    name: "Google AI Mode",
    url: "https://www.google.com/search",
    channelSlug: "google-ai-mode-web",
    channelName: "Google AI Mode web",
    promptQueryParam: "q",
    submitStrategy: "deeplink",
    active: true,
  },
  {
    _id: "provider_openai" as Id<"providers">,
    slug: "openai",
    name: "OpenAI",
    url: "https://chatgpt.com",
    channelSlug: "openai-chatgpt-web",
    channelName: "ChatGPT web",
    sessionMode: "stored",
    sessionProfileDir: "runner/profiles/chatgpt",
    submitStrategy: "deeplink",
    active: true,
  },
  {
    _id: "provider_claude" as Id<"providers">,
    slug: "claude",
    name: "Claude",
    url: "https://claude.ai",
    channelSlug: "claude-web",
    channelName: "Claude web",
    active: false,
  },
];

function renderProvidersPage(props: Partial<ProvidersPageProps> = {}) {
  return render(
    <TooltipProvider>
      <ProvidersPage
        providers={providers}
        onUpdateProvider={vi.fn()}
        {...props}
      />
    </TooltipProvider>
  );
}

describe("ProvidersPage", () => {
  it("allows saving a session for a blocked provider without claiming it is ready", async () => {
    const user = userEvent.setup();
    const onUpdateProvider = vi.fn();
    renderProvidersPage({
      providers: [
        {
          ...providers[0],
          slug: "mistral",
          name: "Le Chat",
          latestStatus: "blocked",
          sessionMode: "guest",
        },
      ],
      onUpdateProvider,
    });
    expect(screen.getByText("Blocked")).toBeTruthy();
    expect(screen.queryByText("Ready")).toBeNull();
    expect(
      screen
        .getByRole("button", { name: "Open Le Chat session" })
        .hasAttribute("disabled")
    ).toBe(false);
    await user.click(
      screen.getByRole("switch", { name: "Use stored session for Le Chat" })
    );
    expect(onUpdateProvider).toHaveBeenCalledWith({
      id: providers[0]._id,
      sessionMode: "stored",
    });
  });

  it("keeps secondary provider details out of the table and on tooltip triggers", async () => {
    const user = userEvent.setup();

    renderProvidersPage();

    expect(screen.queryByText("google-ai-mode-web")).toBeNull();
    expect(screen.queryByText("Deep link")).toBeNull();
    expect(screen.queryByText("Runner pending")).toBeNull();
    expect(screen.queryByText("Not supported")).toBeNull();
    expect(screen.queryByRole("switch", { name: "Enable Claude" })).toBeNull();

    const unavailable = screen.getByText("Unavailable");
    await user.hover(unavailable);
    expect(
      (await screen.findAllByText("Runner pending")).length
    ).toBeGreaterThan(0);
    await user.unhover(unavailable);

    expect(
      screen.getAllByRole("button", { name: "Supported: Deep link" }).length
    ).toBeGreaterThan(0);
    expect(screen.getByText("Runner").className).toContain("underline");
  });
});
