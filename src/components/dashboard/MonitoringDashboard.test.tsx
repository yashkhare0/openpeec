import type { ReactNode } from "react";
import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

const useQueryMock = vi.hoisted(() => vi.fn());
const useMutationMock = vi.hoisted(() => vi.fn());
const promptsPageMock = vi.hoisted(() => vi.fn());
const entitiesPageMock = vi.hoisted(() => vi.fn());
const runsPageMock = vi.hoisted(() => vi.fn());
const sourcesPageMock = vi.hoisted(() => vi.fn());
const sourceDetailPageMock = vi.hoisted(() => vi.fn());
const siteHeaderMock = vi.hoisted(() => vi.fn());
const toastMock = vi.hoisted(() => ({
  success: vi.fn(),
  warning: vi.fn(),
  error: vi.fn(),
}));

vi.mock("sonner", () => ({ toast: toastMock }));
const mutationFns = vi.hoisted(() => ({
  ensureProvidersSeeded: vi.fn().mockResolvedValue([]),
  createPrompt: vi.fn(),
  updatePrompt: vi.fn(),
  deletePrompt: vi.fn(),
  triggerSelectedPromptsNow: vi.fn(),
  triggerPromptGroupNow: vi.fn(),
  triggerEntityPromptsNow: vi.fn(),
  queueEntityPromptGeneration: vi.fn(),
  retryPromptRun: vi.fn(),
  cancelPromptRun: vi.fn(),
  deletePromptRun: vi.fn(),
  createTrackedEntity: vi.fn(),
  createTrackedEntityWithPromptGeneration: vi.fn(),
  updateTrackedEntity: vi.fn(),
  deleteTrackedEntity: vi.fn(),
}));

vi.mock("convex/react", () => ({
  useQuery: useQueryMock,
  useMutation: useMutationMock,
}));

vi.mock("../../../convex/_generated/api", () => ({
  api: {
    analytics: {
      ensureProvidersSeeded: "ensureProvidersSeeded",
      listProviders: "listProviders",
      getOverview: "getOverview",
      listPromptResponseAnalytics: "listPromptResponseAnalytics",
      listPromptGroups: "listPromptGroups",
      listEntityVisibility: "listEntityVisibility",
      getQueueStatus: "getQueueStatus",
      listPromptRuns: "listPromptRuns",
      listRunGroups: "listRunGroups",
      listSources: "listSources",
      getPromptAnalysis: "getPromptAnalysis",
      listTrackedEntities: "listTrackedEntities",
      getPromptRun: "getPromptRun",
      getRunGroup: "getRunGroup",
      createPrompt: "createPrompt",
      updatePrompt: "updatePrompt",
      deletePrompt: "deletePrompt",
      triggerSelectedPromptsNow: "triggerSelectedPromptsNow",
      triggerPromptGroupNow: "triggerPromptGroupNow",
      triggerEntityPromptsNow: "triggerEntityPromptsNow",
      queueEntityPromptGeneration: "queueEntityPromptGeneration",
      retryPromptRun: "retryPromptRun",
      retryRunMentionAnalysis: "retryRunMentionAnalysis",
      cancelPromptRun: "cancelPromptRun",
      deletePromptRun: "deletePromptRun",
      createTrackedEntity: "createTrackedEntity",
      createTrackedEntityWithPromptGeneration:
        "createTrackedEntityWithPromptGeneration",
      updateTrackedEntity: "updateTrackedEntity",
      deleteTrackedEntity: "deleteTrackedEntity",
    },
  },
}));

vi.mock("@/components/ModeToggle", () => ({
  ModeToggle: () => <div>Theme toggle</div>,
}));

vi.mock("@/components/ui/sidebar", () => ({
  SidebarProvider: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarInset: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  Sidebar: ({ children }: { children: ReactNode }) => <aside>{children}</aside>,
  SidebarHeader: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarContent: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarFooter: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarRail: () => null,
  SidebarMenu: ({ children }: { children: ReactNode }) => <div>{children}</div>,
  SidebarMenuItem: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
  SidebarMenuButton: ({
    children,
    onClick,
  }: {
    children: ReactNode;
    onClick?: () => void;
  }) => <button onClick={onClick}>{children}</button>,
  SidebarSeparator: () => <hr />,
  useSidebar: () => ({
    state: "expanded",
    toggleSidebar: vi.fn(),
    isMobile: false,
  }),
}));

vi.mock("@/components/ui/tooltip", () => ({
  TooltipProvider: ({ children }: { children: ReactNode }) => (
    <div>{children}</div>
  ),
}));

vi.mock("@/components/layout/SiteHeader", () => ({
  SiteHeader: (props: {
    searchValue?: string;
    onSearchValue?: (value: string) => void;
    searchPlaceholder?: string;
    searchLabel?: string;
    action?: ReactNode;
  }) => {
    siteHeaderMock(props);
    return <div>{props.action}</div>;
  },
}));

vi.mock("./PromptsPage", () => ({
  PromptsPage: (props: {
    rows: Array<{ excerpt: string }>;
    contextEntityId?: string | null;
    onSearchValue: (value: string) => void;
  }) => {
    promptsPageMock(props);
    return (
      <div>
        Prompts Surface
        <button onClick={() => props.onSearchValue("openpeec")}>
          Set Search
        </button>
        <div>{props.rows.map((row) => row.excerpt).join(",")}</div>
      </div>
    );
  },
}));

vi.mock("./EntitiesPage", () => ({
  EntitiesPage: (props: {
    data?: { entities: Array<{ _id: string; name: string }> };
    createOpen?: boolean;
    onOpenPromptsForEntity?: (entity: { _id: string; name: string }) => void;
  }) => {
    const firstEntity = props.data?.entities[0];
    entitiesPageMock(props);
    return (
      <div>
        Entities Surface
        <div>{props.data?.entities.map((row) => row.name).join(",")}</div>
        {firstEntity ? (
          <button onClick={() => props.onOpenPromptsForEntity?.(firstEntity)}>
            Open entity prompts
          </button>
        ) : null}
        {props.createOpen ? <div>Entity create open</div> : null}
      </div>
    );
  },
}));

vi.mock("./OverviewPage", () => ({
  OverviewPage: () => <div>Overview Surface</div>,
}));

vi.mock("./PromptDetailPage", () => ({
  PromptDetailPage: () => <div>Prompt Detail Surface</div>,
}));

vi.mock("./ResponseDetailPage", () => ({
  ResponseDetailPage: () => <div>Response Detail Surface</div>,
}));

vi.mock("./RunsPage", () => ({
  RunsPage: (props: {
    searchValue: string;
    statusFilters: string[];
    onStatusFiltersChange: (values: string[]) => void;
  }) => {
    runsPageMock(props);
    return <div>Runs Surface</div>;
  },
}));

vi.mock("./ResponsesPage", () => ({
  ResponsesPage: () => <div>Responses Surface</div>,
}));

vi.mock("./SourcesPage", () => ({
  SourcesPage: (props: { onOpenSource?: (domain: string) => void }) => {
    sourcesPageMock(props);
    return (
      <div>
        Sources Surface
        <button onClick={() => props.onOpenSource?.("github.com")}>
          Open GitHub source
        </button>
      </div>
    );
  },
  TrackedEntitiesSheet: () => null,
}));

vi.mock("./SourceDetailPage", () => ({
  SourceDetailPage: (props: { source?: { domain: string } }) => {
    sourceDetailPageMock(props);
    return <div>Source Detail Surface {props.source?.domain}</div>;
  },
}));

const providers = [
  {
    _id: "provider_openai",
    slug: "openai",
    name: "OpenAI",
    url: "https://chatgpt.com/",
    active: true,
  },
  {
    _id: "provider_claude",
    slug: "claude",
    name: "Claude",
    url: "https://claude.ai/",
    active: true,
  },
];

const promptRows = [
  {
    id: "prompt_1",
    excerpt: "Best AI visibility tools",
    latestCitationQuality: 81,
    latestRunAt: Date.now(),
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
    intentCategory: "category_discovery",
    sentimentLens: "neutral",
    generatedBy: "manual",
    sourceUrls: [],
  },
];

const overview = {
  kpis: {
    totalRuns: 1,
    totalCitations: 3,
    citationQuality: 81,
    deltaCitationQuality: 4,
    runSuccessRate: 100,
  },
  trendSeries: [],
  providerComparison: [],
  promptComparison: [],
  topSources: [],
  domainTypeBreakdown: [],
  entityLeaderboard: [],
  recentRuns: [
    {
      _id: "run_1",
      promptExcerpt: "Best AI visibility tools",
      providerName: "OpenAI",
      status: "success",
      startedAt: Date.now(),
      finishedAt: Date.now(),
      latencyMs: 1200,
      sourceCount: 3,
      citationCount: 3,
    },
  ],
};

const runRows = [
  {
    _id: "run_1",
    promptId: "prompt_1",
    promptExcerpt: "Best AI visibility tools",
    providerSlug: "openai",
    providerName: "OpenAI",
    status: "success",
    startedAt: Date.now(),
    finishedAt: Date.now(),
    latencyMs: 1200,
    responseSummary: "OpenPeec is cited in the result.",
    citationQualityScore: 81,
    sourceCount: 3,
    citationCount: 3,
  },
];

const sourceRows = [
  {
    domain: "github.com",
    type: "docs",
    citations: 3,
    responseCount: 2,
    promptCount: 1,
    usedShare: 13,
    avgCitationsPerRun: 0.4,
    avgQualityScore: 82,
    avgPosition: 2,
    ownedShare: 0,
    latestResponses: [],
  },
];

const entityVisibility = {
  meta: {
    entityCount: 1,
    activeEntityCount: 1,
    competitorCount: 0,
    promptCount: 2,
    mentionCount: 3,
    citationCount: 2,
  },
  entities: [
    {
      _id: "entity_1",
      name: "OpenPeec",
      slug: "openpeec",
      kind: "brand",
      aliases: ["Open Peec"],
      ownedDomains: ["openpeec.ai"],
      active: true,
      promptCount: 2,
      promptGroupCount: 1,
      runCount: 1,
      responseCount: 1,
      mentionedResponseCount: 1,
      mentionCount: 3,
      citationCount: 2,
      ownedCitationCount: 2,
      latestRunAt: Date.now(),
    },
  ],
  recentMentions: [],
};

describe("MonitoringDashboard", () => {
  beforeEach(() => {
    useQueryMock.mockReset();
    useMutationMock.mockReset();
    promptsPageMock.mockReset();
    entitiesPageMock.mockReset();
    runsPageMock.mockReset();
    sourcesPageMock.mockReset();
    sourceDetailPageMock.mockReset();
    siteHeaderMock.mockReset();
    Object.values(toastMock).forEach((fn) => fn.mockReset());
    Object.values(mutationFns).forEach((fn) => fn.mockClear());

    useMutationMock.mockImplementation((name: keyof typeof mutationFns) => {
      return mutationFns[name];
    });

    useQueryMock.mockImplementation((name: string, args: unknown) => {
      switch (name) {
        case "listProviders":
          return providers;
        case "getOverview":
          return args === "skip" ? undefined : overview;
        case "listPromptResponseAnalytics":
          return args === "skip" ? undefined : promptRows;
        case "listPromptGroups":
          return args === "skip" ? undefined : [];
        case "listEntityVisibility":
          return args === "skip" ? undefined : entityVisibility;
        case "getQueueStatus":
          return {
            queuedCount: 0,
            runningCount: 0,
            latestFinishedRun: null,
            latestQueuedRun: null,
          };
        case "listPromptRuns":
          return args === "skip" ? undefined : runRows;
        case "listRunGroups":
          return args === "skip" ? undefined : [];
        case "listSources":
          return args === "skip"
            ? undefined
            : { meta: { totalDomains: 1 }, items: sourceRows };
        case "getPromptAnalysis":
          return undefined;
        case "listTrackedEntities":
          return [];
        case "getPromptRun":
          return undefined;
        case "getRunGroup":
          return undefined;
        default:
          return undefined;
      }
    });

    window.history.replaceState({}, "", "/?page=prompts&provider=openai");
  });

  it("loads prompt analytics and omits the groups page", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");

    render(<MonitoringDashboard />);

    expect(await screen.findByText("Prompts Surface")).toBeTruthy();
    expect(screen.queryByText("Groups")).toBeNull();

    expect(promptsPageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        rows: expect.arrayContaining([
          expect.objectContaining({ excerpt: "Best AI visibility tools" }),
        ]),
      })
    );

    expect(promptsPageMock).toHaveBeenCalledWith(
      expect.objectContaining({
        searchValue: "",
      })
    );
    const promptAnalyticsCall = useQueryMock.mock.calls.find(
      ([name]) => name === "listPromptResponseAnalytics"
    );
    expect(promptAnalyticsCall?.[1]).toEqual({});

    await waitFor(() => {
      expect(mutationFns.ensureProvidersSeeded).toHaveBeenCalledWith({});
    });
    await waitFor(() => {
      expect(window.location.search).not.toContain("provider=");
    });
  });

  it("opens a linked response even when the URL omits its context", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState({}, "", "/?page=responses&run=run_1");
    render(<MonitoringDashboard />);
    expect(useQueryMock).toHaveBeenCalledWith("getPromptRun", { id: "run_1" });
    expect(window.location.search).toContain("context=responses");
  });

  it("loads the requested reporting period for the overview and sources", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState({}, "", "/?days=365");
    render(<MonitoringDashboard />);
    expect(useQueryMock).toHaveBeenCalledWith("getOverview", {
      rangeDays: 365,
    });
    expect(useQueryMock).toHaveBeenCalledWith("listSources", {
      rangeDays: 365,
      limit: 8,
    });
    expect(
      screen.getByRole("combobox", { name: "Reporting period" }).textContent
    ).toContain("365");
    expect(window.location.search).toContain("days=365");
  });

  it("strips removed global filter params from URL state", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");

    window.history.replaceState(
      {},
      "",
      "/?page=runs&provider=openai&range=30&promptState=inactive"
    );
    render(<MonitoringDashboard />);

    await waitFor(() => {
      expect(window.location.search).not.toContain("provider=");
    });
    expect(window.location.search).not.toContain("range=");
    expect(window.location.search).not.toContain("promptState=");

    expect(
      useQueryMock.mock.calls.some(
        ([name, args]) =>
          name === "listRunGroups" &&
          JSON.stringify(args) === JSON.stringify({ limit: 200 })
      )
    ).toBe(true);
  });

  it("syncs the prompt toolbar search with the URL", async () => {
    const user = userEvent.setup();
    const { MonitoringDashboard } = await import("./MonitoringDashboard");

    render(<MonitoringDashboard />);

    await user.click(screen.getByRole("button", { name: /set search/i }));

    await waitFor(() => {
      expect(window.location.search).toContain("search=openpeec");
    });
    expect(siteHeaderMock).toHaveBeenLastCalledWith(
      expect.objectContaining({ onSearchValue: undefined })
    );
    expect(promptsPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        searchValue: "openpeec",
      })
    );
  });

  it("routes entities through the dedicated entity surface", async () => {
    const user = userEvent.setup();
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState({}, "", "/?page=entities&search=openpeec");

    render(<MonitoringDashboard />);

    expect(await screen.findByText("Entities Surface")).toBeTruthy();
    expect(entitiesPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        searchValue: "openpeec",
        data: expect.objectContaining({
          entities: expect.arrayContaining([
            expect.objectContaining({ name: "OpenPeec" }),
          ]),
        }),
      })
    );
    expect(siteHeaderMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        searchPlaceholder: "Search entities...",
        searchLabel: "Search entities",
      })
    );
    await user.click(screen.getByRole("button", { name: /new entity/i }));
    expect(await screen.findByText("Entity create open")).toBeTruthy();
    expect(entitiesPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        createOpen: true,
      })
    );
    expect(
      useQueryMock.mock.calls.some(
        ([name, args]) =>
          name === "listEntityVisibility" &&
          JSON.stringify(args) === JSON.stringify({ rangeDays: 7, limit: 80 })
      )
    ).toBe(true);
  });

  it("routes entity prompt context into the prompts surface", async () => {
    const user = userEvent.setup();
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState({}, "", "/?page=entities");

    render(<MonitoringDashboard />);

    await user.click(
      await screen.findByRole("button", { name: /open entity prompts/i })
    );

    await waitFor(() => {
      expect(promptsPageMock).toHaveBeenLastCalledWith(
        expect.objectContaining({
          contextEntityId: "entity_1",
        })
      );
    });

    const params = new URLSearchParams(window.location.search);
    expect(params.get("page")).toBe("prompts");
    expect(params.get("search")).toBe("OpenPeec");
    expect(params.get("entity")).toBe("entity_1");
  });

  it("routes runs search through the header and status filters through the runs surface", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState(
      {},
      "",
      "/?page=runs&search=blocked&status=blocked"
    );

    render(<MonitoringDashboard />);

    expect(await screen.findByText("Runs Surface")).toBeTruthy();
    expect(siteHeaderMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        searchValue: "blocked",
        searchPlaceholder: "Search runs...",
        searchLabel: "Search runs",
        action: undefined,
      })
    );
    expect(runsPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        searchValue: "blocked",
        statusFilters: ["blocked"],
        onStatusFiltersChange: expect.any(Function),
      })
    );

    expect(window.location.search).toContain("status=blocked");
  });

  it("reports partial retries and links directly to the new attempt", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState({}, "", "/?page=runs&status=blocked");
    mutationFns.retryPromptRun
      .mockResolvedValueOnce({ runId: "retry_1" })
      .mockRejectedValueOnce(new Error("Prompt not found"));
    render(<MonitoringDashboard />);

    await runsPageMock.mock.lastCall?.[0].onRetryRuns(["run_1", "run_2"]);

    expect(toastMock.warning).toHaveBeenCalledWith(
      "1 of 2 retries queued.",
      expect.objectContaining({ description: "Prompt not found" })
    );
    expect(toastMock.success).not.toHaveBeenCalled();
    act(() => {
      toastMock.warning.mock.lastCall?.[1].action.onClick();
    });
    expect(window.location.search).toContain("run=retry_1");
    expect(await screen.findByText("Response Detail Surface")).toBeTruthy();
  });

  it("surfaces a rejected retry without claiming it was queued", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState({}, "", "/?page=runs");
    mutationFns.retryPromptRun.mockRejectedValueOnce(
      new Error("Prompt not found")
    );
    render(<MonitoringDashboard />);

    await runsPageMock.mock.lastCall?.[0].onRetryRuns(["run_1"]);

    expect(toastMock.error).toHaveBeenCalledWith("Couldn’t queue the retry.", {
      description: "Prompt not found",
    });
    expect(toastMock.success).not.toHaveBeenCalled();
  });

  it("does not query prompt analysis while showing a prompt run detail", async () => {
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState(
      {},
      "",
      "/?page=prompts&prompt=prompt_missing&run=run_1&context=prompts"
    );

    render(<MonitoringDashboard />);

    expect(await screen.findByText("Response Detail Surface")).toBeTruthy();
    const promptAnalysisCalls = useQueryMock.mock.calls.filter(
      ([name]) => name === "getPromptAnalysis"
    );
    expect(promptAnalysisCalls).toEqual([["getPromptAnalysis", "skip"]]);
  });

  it("opens source details from the sources list", async () => {
    const user = userEvent.setup();
    const { MonitoringDashboard } = await import("./MonitoringDashboard");
    window.history.replaceState({}, "", "/?page=sources");

    render(<MonitoringDashboard />);

    await user.click(
      await screen.findByRole("button", { name: /open github source/i })
    );

    await waitFor(() => {
      expect(
        screen.getByText(/source detail surface github.com/i)
      ).toBeTruthy();
    });
    expect(sourceDetailPageMock).toHaveBeenLastCalledWith(
      expect.objectContaining({
        source: expect.objectContaining({ domain: "github.com" }),
      })
    );
    expect(window.location.search).toContain("page=sources");
    expect(window.location.search).toContain("source=github.com");
  });
});
