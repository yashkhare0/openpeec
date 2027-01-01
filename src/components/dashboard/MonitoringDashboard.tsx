import { useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import { useMutation, useQuery } from "convex/react";
import {
  ArrowUpRight,
  ListChecks,
  MoreHorizontal,
  Pencil,
  Play,
  Plus,
  Trash2,
} from "lucide-react";
import { toast } from "sonner";

import type { Id } from "../../../convex/_generated/dataModel";
import { api } from "../../../convex/_generated/api";

import { AppSidebar } from "@/components/layout/AppSidebar";
import {
  SiteHeader,
  type SiteHeaderBreadcrumb,
} from "@/components/layout/SiteHeader";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SidebarInset, SidebarProvider } from "@/components/ui/sidebar";
import { Textarea } from "@/components/ui/textarea";
import { TooltipProvider } from "@/components/ui/tooltip";

import {
  PromptCategorisationFields,
  type PromptCategorisationValue,
} from "./components/PromptCategorisationFields";
import { DeleteConfirmationDialog } from "./components/DeleteConfirmationDialog";
import { parseSourceUrls } from "@/lib/prompt-categorisation";
import {
  ListFilterDropdown,
  type ListFilterOption,
} from "./components/ListFilterDropdown";
import type {
  PromptFunnelStage,
  PromptGeneratedBy,
  PromptIntentCategory,
  PromptPriority,
  PromptSentimentLens,
} from "@/lib/prompt-categorisation";
import { StatusBanner } from "./components/StatusBanner";
import { EntitiesPage } from "./EntitiesPage";
import { EntityDetailPage } from "./EntityDetailPage";
import { OverviewPage } from "./OverviewPage";
import { PromptDetailPage } from "./PromptDetailPage";
import { PromptsPage } from "./PromptsPage";
import { ProvidersPage } from "./ProvidersPage";
import { ResponseDetailPage } from "./ResponseDetailPage";
import { ResponsesPage, type ResponseStatusFilterValue } from "./ResponsesPage";
import { RunGroupDetailPage } from "./RunGroupDetailPage";
import { RunsPage } from "./RunsPage";
import {
  RUN_STATUS_FILTER_OPTIONS,
  type RunStatusFilterValue,
} from "./run-status-filters";
import { SourceDetailPage } from "./SourceDetailPage";
import { SourcesPage, TrackedEntitiesSheet } from "./SourcesPage";

type PageKey =
  | "overview"
  | "entities"
  | "prompts"
  | "providers"
  | "runs"
  | "responses"
  | "sources";
type Tone = "positive" | "negative" | "neutral";
type TrackedKind = "brand" | "competitor" | "product" | "feature" | "other";
type RunDetailContext = "prompts" | "runs" | "responses" | null;
type ProviderStateFilterValue = "active" | "paused" | "unavailable";
type ProviderSessionFilterValue = "stored" | "guest";

const DASHBOARD_PAGES: PageKey[] = [
  "overview",
  "entities",
  "prompts",
  "providers",
  "runs",
  "responses",
  "sources",
];
const DEFAULT_RANGE_DAYS = 7;
const REPORT_RANGES = [7, 30, 90, 365];
const PAGE_DESCRIPTIONS: Record<PageKey, string> = {
  overview:
    "Monitor AI visibility, source quality, and recent prompt activity across tracked entities.",
  entities: "Manage brands and competitors, then curate GEO/AEO prompts.",
  prompts:
    "Categorise GEO/AEO prompts by intent, sentiment lens, entity, and group.",
  providers:
    "Configure AI providers, availability, and local session settings for queued runs.",
  runs: "Review queued and completed prompt runs across providers.",
  responses:
    "Inspect captured AI responses, source counts, and citation quality.",
  sources: "Track citation domains, source quality, and ownership signals.",
};
const DETAIL_DESCRIPTIONS = {
  entity:
    "Review prompt coverage, runs, mentions, and citations for this entity.",
  prompt:
    "Review response history, categorisation, and citation behaviour for this prompt.",
  response:
    "Inspect a captured provider response, citations, and run diagnostics.",
  run: "Inspect execution status, provider output, sources, and citations for this run.",
  runGroup: "Compare provider runs for the same prompt execution.",
  source: "Review citations and prompts associated with this source domain.",
};
const RESPONSE_STATUS_FILTER_OPTIONS: Array<
  ListFilterOption<ResponseStatusFilterValue>
> = RUN_STATUS_FILTER_OPTIONS;
const PROVIDER_STATE_FILTER_OPTIONS: Array<
  ListFilterOption<ProviderStateFilterValue>
> = [
  { value: "active", label: "Active" },
  { value: "paused", label: "Paused" },
  { value: "unavailable", label: "Unavailable" },
];
const PROVIDER_SESSION_FILTER_OPTIONS: Array<
  ListFilterOption<ProviderSessionFilterValue>
> = [
  { value: "stored", label: "Stored session" },
  { value: "guest", label: "Guest session" },
];

type PromptActionPrompt = {
  _id: Id<"prompts">;
  excerpt: string;
  promptText: string;
  entityId?: Id<"trackedEntities">;
  promptGroupId?: Id<"promptGroups">;
  intentCategory: PromptIntentCategory;
  sentimentLens: PromptSentimentLens;
  funnelStage?: PromptFunnelStage;
  audience?: string;
  topic?: string;
  priority?: PromptPriority;
  generatedBy: PromptGeneratedBy;
  generationRationale?: string;
  sourceUrls: string[];
  active: boolean;
};

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Action failed.";
}

function promptActionLabel(prompt: PromptActionPrompt) {
  return prompt.excerpt.trim() || prompt.promptText.trim() || "Prompt";
}

function promptEditFormFor(
  prompt: PromptActionPrompt
): PromptCategorisationValue {
  return {
    entityId: prompt.entityId,
    promptGroupId: prompt.promptGroupId,
    intentCategory: prompt.intentCategory,
    sentimentLens: prompt.sentimentLens,
    funnelStage: prompt.funnelStage,
    audience: prompt.audience ?? "",
    topic: prompt.topic ?? "",
    priority: prompt.priority,
    generatedBy: prompt.generatedBy,
    generationRationale: prompt.generationRationale ?? "",
    sourceUrlsText: prompt.sourceUrls.join("\n"),
    active: prompt.active,
  };
}

function PromptDetailHeaderActions({
  prompt,
  onEdit,
  onRun,
  onDelete,
}: {
  prompt: PromptActionPrompt;
  onEdit: () => void;
  onRun: () => void;
  onDelete: () => void;
}) {
  const label = promptActionLabel(prompt);
  const [deleteOpen, setDeleteOpen] = useState(false);

  return (
    <div className="flex items-center justify-end">
      <div className="hidden items-center gap-2 md:flex">
        <Button type="button" variant="outline" size="sm" onClick={onEdit}>
          <Pencil data-icon="inline-start" />
          Edit
        </Button>
        <Button type="button" size="sm" onClick={onRun}>
          <Play data-icon="inline-start" />
          Run
        </Button>
        <Button
          type="button"
          variant="destructive"
          size="sm"
          onClick={() => setDeleteOpen(true)}
        >
          <Trash2 data-icon="inline-start" />
          Delete
        </Button>
      </div>

      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            variant="outline"
            size="icon"
            className="md:hidden"
            aria-label={`Actions for ${label}`}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end">
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={onEdit}>
              <Pencil />
              Edit
            </DropdownMenuItem>
            <DropdownMenuItem onClick={onRun}>
              <Play />
              Run
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
            >
              <Trash2 />
              Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteConfirmationDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete prompt?"
        description={`This will permanently delete "${label}".`}
        confirmLabel="Delete prompt"
        onConfirm={onDelete}
      />
    </div>
  );
}

function isPageKey(value: string | null): value is PageKey {
  return value !== null && DASHBOARD_PAGES.includes(value as PageKey);
}

function uniqueValues<T extends string>(values: T[]): T[] {
  return Array.from(new Set(values));
}

function readFilterValues<T extends string>(
  params: URLSearchParams,
  key: string,
  allowedValues?: readonly T[]
): T[] {
  const values = params
    .getAll(key)
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean) as T[];

  const filteredValues = allowedValues
    ? values.filter((value) => allowedValues.includes(value))
    : values;

  return uniqueValues(filteredValues);
}

function writeFilterValues<T extends string>(
  params: URLSearchParams,
  key: string,
  values: T[]
) {
  values.forEach((value) => params.append(key, value));
}

function filterOptionValues<T extends string>(
  options: Array<ListFilterOption<T>>
): T[] {
  return options.map((option) => option.value);
}

function toProviderSessionFilterValue(provider: {
  slug: string;
  sessionMode?: "guest" | "stored";
}): ProviderSessionFilterValue {
  return (
    provider.sessionMode ?? (provider.slug === "openai" ? "stored" : "guest")
  );
}

function toProviderStateFilterValue(provider: {
  slug: string;
  active: boolean;
}): ProviderStateFilterValue {
  if (provider.active) {
    return "active";
  }

  return provider.slug === "openai" || provider.slug === "google-ai-mode"
    ? "paused"
    : "unavailable";
}

function titleCase(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((item) => item.charAt(0).toUpperCase() + item.slice(1).toLowerCase())
    .join(" ");
}

function parseDashboardUrlState(): {
  page: PageKey;
  rangeDays: number;
  promptSearch: string;
  runStatusFilters: RunStatusFilterValue[];
  responseStatusFilters: ResponseStatusFilterValue[];
  responseProviderFilters: string[];
  providerStateFilters: ProviderStateFilterValue[];
  providerSessionFilters: ProviderSessionFilterValue[];
  sourceTypeFilters: string[];
  selectedPromptId: Id<"prompts"> | null;
  selectedRunId: Id<"promptRuns"> | null;
  selectedRunGroupId: string | null;
  selectedSourceDomain: string | null;
  selectedEntityId: Id<"trackedEntities"> | null;
  runDetailContext: RunDetailContext;
} {
  const params = new URLSearchParams(window.location.search);
  const pageValue = params.get("page");
  const page = isPageKey(pageValue) ? pageValue : "overview";
  const contextValue =
    params.get("context") ??
    (params.get("run") || params.get("group") ? page : null);
  const days = Number(params.get("days"));

  return {
    page,
    rangeDays: REPORT_RANGES.includes(days) ? days : DEFAULT_RANGE_DAYS,
    promptSearch: params.get("search")?.trim() || "",
    runStatusFilters: readFilterValues(
      params,
      "status",
      filterOptionValues(RUN_STATUS_FILTER_OPTIONS)
    ),
    responseStatusFilters: readFilterValues(
      params,
      "responseStatus",
      filterOptionValues(RESPONSE_STATUS_FILTER_OPTIONS)
    ),
    responseProviderFilters: readFilterValues(params, "responseProvider"),
    providerStateFilters: readFilterValues(
      params,
      "providerState",
      filterOptionValues(PROVIDER_STATE_FILTER_OPTIONS)
    ),
    providerSessionFilters: readFilterValues(
      params,
      "providerSession",
      filterOptionValues(PROVIDER_SESSION_FILTER_OPTIONS)
    ),
    sourceTypeFilters: readFilterValues(params, "sourceType"),
    selectedPromptId:
      (params.get("prompt")?.trim() as Id<"prompts"> | null) ?? null,
    selectedRunId:
      (params.get("run")?.trim() as Id<"promptRuns"> | null) ?? null,
    selectedRunGroupId: params.get("group")?.trim() || null,
    selectedSourceDomain: params.get("source")?.trim() || null,
    selectedEntityId:
      (params.get("entity")?.trim() as Id<"trackedEntities"> | null) ?? null,
    runDetailContext: (contextValue === "prompts" ||
    contextValue === "runs" ||
    contextValue === "responses"
      ? contextValue
      : null) as RunDetailContext,
  };
}

function writeDashboardUrlState(state: {
  page: PageKey;
  rangeDays: number;
  promptSearch: string;
  runStatusFilters: RunStatusFilterValue[];
  responseStatusFilters: ResponseStatusFilterValue[];
  responseProviderFilters: string[];
  providerStateFilters: ProviderStateFilterValue[];
  providerSessionFilters: ProviderSessionFilterValue[];
  sourceTypeFilters: string[];
  selectedPromptId: Id<"prompts"> | null;
  selectedRunId: Id<"promptRuns"> | null;
  selectedRunGroupId: string | null;
  selectedSourceDomain: string | null;
  selectedEntityId: Id<"trackedEntities"> | null;
  runDetailContext: RunDetailContext;
}) {
  const params = new URLSearchParams();
  if (state.page !== "overview") {
    params.set("page", state.page);
  }
  if (state.rangeDays !== DEFAULT_RANGE_DAYS) {
    params.set("days", String(state.rangeDays));
  }
  if (state.promptSearch) {
    params.set("search", state.promptSearch);
  }
  if (state.page === "runs") {
    writeFilterValues(params, "status", state.runStatusFilters);
  }
  if (state.page === "responses") {
    writeFilterValues(params, "responseStatus", state.responseStatusFilters);
    writeFilterValues(
      params,
      "responseProvider",
      state.responseProviderFilters
    );
  }
  if (state.page === "providers") {
    writeFilterValues(params, "providerState", state.providerStateFilters);
    writeFilterValues(params, "providerSession", state.providerSessionFilters);
  }
  if (state.page === "sources") {
    writeFilterValues(params, "sourceType", state.sourceTypeFilters);
  }
  if (state.selectedPromptId) {
    params.set("prompt", String(state.selectedPromptId));
  }
  if (state.selectedRunId) {
    params.set("run", String(state.selectedRunId));
  }
  if (state.selectedRunGroupId) {
    params.set("group", state.selectedRunGroupId);
  }
  if (state.page === "sources" && state.selectedSourceDomain) {
    params.set("source", state.selectedSourceDomain);
  }
  if (
    (state.page === "entities" || state.page === "prompts") &&
    state.selectedEntityId
  ) {
    params.set("entity", String(state.selectedEntityId));
  }
  if (state.runDetailContext) {
    params.set("context", state.runDetailContext);
  }

  const search = params.toString();
  const nextUrl = `${window.location.pathname}${search ? `?${search}` : ""}`;
  if (nextUrl !== `${window.location.pathname}${window.location.search}`) {
    window.history.replaceState(null, "", nextUrl);
  }
}

function useLastDefinedValue<T>(value: T | undefined, scopeKey: string) {
  const ref = useRef<{ scopeKey: string; value: T | undefined }>({
    scopeKey,
    value: undefined,
  });

  if (ref.current.scopeKey !== scopeKey) {
    ref.current = { scopeKey, value };
  } else if (value !== undefined) {
    ref.current.value = value;
  }

  return value ?? ref.current.value;
}

export function MonitoringDashboard() {
  const initialUrlState = useMemo(() => parseDashboardUrlState(), []);
  const [page, setPage] = useState<PageKey>(initialUrlState.page);
  const [rangeDays, setRangeDays] = useState(initialUrlState.rangeDays);
  const [promptSearch, setPromptSearch] = useState(
    initialUrlState.promptSearch
  );
  const [runStatusFilters, setRunStatusFilters] = useState<
    RunStatusFilterValue[]
  >(initialUrlState.runStatusFilters);
  const [responseStatusFilters, setResponseStatusFilters] = useState<
    ResponseStatusFilterValue[]
  >(initialUrlState.responseStatusFilters);
  const [responseProviderFilters, setResponseProviderFilters] = useState<
    string[]
  >(initialUrlState.responseProviderFilters);
  const [providerStateFilters, setProviderStateFilters] = useState<
    ProviderStateFilterValue[]
  >(initialUrlState.providerStateFilters);
  const [providerSessionFilters, setProviderSessionFilters] = useState<
    ProviderSessionFilterValue[]
  >(initialUrlState.providerSessionFilters);
  const [sourceTypeFilters, setSourceTypeFilters] = useState<string[]>(
    initialUrlState.sourceTypeFilters
  );
  const [promptCreateOpen, setPromptCreateOpen] = useState(false);
  const [entityCreateOpen, setEntityCreateOpen] = useState(false);
  const [promptEditOpen, setPromptEditOpen] = useState(false);
  const [trackedEntitiesOpen, setTrackedEntitiesOpen] = useState(false);
  const [promptEditText, setPromptEditText] = useState("");
  const [promptEditForm, setPromptEditForm] =
    useState<PromptCategorisationValue>(() => ({
      intentCategory: "uncategorized",
      sentimentLens: "neutral",
      audience: "",
      topic: "",
      generatedBy: "manual",
      generationRationale: "",
      sourceUrlsText: "",
      active: true,
    }));
  const [selectedPromptId, setSelectedPromptId] =
    useState<Id<"prompts"> | null>(initialUrlState.selectedPromptId);
  const [selectedRunId, setSelectedRunId] = useState<Id<"promptRuns"> | null>(
    initialUrlState.selectedRunId
  );
  const [selectedRunGroupId, setSelectedRunGroupId] = useState<string | null>(
    initialUrlState.selectedRunGroupId
  );
  const [selectedSourceDomain, setSelectedSourceDomain] = useState<
    string | null
  >(initialUrlState.selectedSourceDomain);
  const [selectedEntityId, setSelectedEntityId] =
    useState<Id<"trackedEntities"> | null>(initialUrlState.selectedEntityId);
  const [sourcePromptFilter, setSourcePromptFilter] = useState<{
    promptId: Id<"prompts">;
    promptExcerpt: string;
  } | null>(null);
  const [runDetailContext, setRunDetailContext] = useState<RunDetailContext>(
    initialUrlState.runDetailContext
  );
  const [newEntityName, setNewEntityName] = useState("");
  const [newEntityDomain, setNewEntityDomain] = useState("");
  const search = useDeferredValue(promptSearch.trim().toLowerCase());

  const promptView =
    page === "prompts"
      ? selectedRunId && runDetailContext === "prompts"
        ? "response"
        : selectedPromptId
          ? "prompt"
          : "list"
      : "list";
  const isOverviewPage = page === "overview";
  const isEntitiesPage = page === "entities";
  const isPromptsPage = page === "prompts";
  const isProvidersPage = page === "providers";
  const isRunsPage = page === "runs";
  const isResponsesPage = page === "responses";
  const isSourcesPage = page === "sources";
  const showingPromptsList = isPromptsPage && promptView === "list";
  const showingRunDetailForRuns =
    page === "runs" && runDetailContext === "runs" && selectedRunId !== null;
  const showingRunGroupDetailForRuns =
    page === "runs" &&
    runDetailContext === "runs" &&
    selectedRunGroupId !== null;
  const showingRunsList =
    isRunsPage && !showingRunDetailForRuns && !showingRunGroupDetailForRuns;
  const showingRunDetailForResponses =
    page === "responses" &&
    runDetailContext === "responses" &&
    selectedRunId !== null;
  const showingResponsesList = isResponsesPage && !showingRunDetailForResponses;
  const showingSourceDetail = isSourcesPage && selectedSourceDomain !== null;
  const showingSourcesList = isSourcesPage && !showingSourceDetail;
  const showingEntityDetail = isEntitiesPage && selectedEntityId !== null;
  const showingEntitiesList = isEntitiesPage && !showingEntityDetail;
  const showHeaderSearch =
    showingEntitiesList ||
    showingRunsList ||
    showingResponsesList ||
    isProvidersPage ||
    showingSourcesList;

  const ensureProvidersSeeded = useMutation(
    api.analytics.ensureProvidersSeeded
  );
  const updateProvider = useMutation(api.analytics.updateProvider);
  const createPrompt = useMutation(api.analytics.createPrompt);
  const updatePrompt = useMutation(api.analytics.updatePrompt);
  const deletePrompt = useMutation(api.analytics.deletePrompt);
  const triggerSelectedPromptsNow = useMutation(
    api.analytics.triggerSelectedPromptsNow
  );
  const triggerPromptGroupNow = useMutation(
    api.analytics.triggerPromptGroupNow
  );
  const triggerEntityPromptsNow = useMutation(
    api.analytics.triggerEntityPromptsNow
  );
  const queueEntityPromptGeneration = useMutation(
    api.analytics.queueEntityPromptGeneration
  );
  const retryAnalysis = useMutation(api.analytics.retryRunMentionAnalysis);
  const handleAnalyze = async (runId: Id<"promptRuns">) => {
    await retryAnalysis({ runId });
  };
  const retryPromptRun = useMutation(api.analytics.retryPromptRun);
  const cancelPromptRun = useMutation(api.analytics.cancelPromptRun);
  const deletePromptRun = useMutation(api.analytics.deletePromptRun);
  const createTrackedEntityWithPromptGeneration = useMutation(
    api.analytics.createTrackedEntityWithPromptGeneration
  );
  const updateTrackedEntity = useMutation(api.analytics.updateTrackedEntity);
  const deleteTrackedEntity = useMutation(api.analytics.deleteTrackedEntity);

  useEffect(() => {
    void ensureProvidersSeeded({}).catch(() => {
      // Ignore seed races during first render; the providers query will settle.
    });
  }, [ensureProvidersSeeded]);

  const overview = useQuery(
    api.analytics.getOverview,
    isOverviewPage ? { rangeDays } : "skip"
  );
  const providers = useQuery(api.analytics.listProviders, {});
  const promptAnalytics = useQuery(
    api.analytics.listPromptResponseAnalytics,
    showingPromptsList
      ? {}
      : showingEntityDetail && selectedEntityId
        ? { entityId: selectedEntityId, rangeDays }
        : "skip"
  );
  const promptGroups = useQuery(
    api.analytics.listPromptGroups,
    isPromptsPage ? { active: true } : "skip"
  );
  const entityVisibility = useQuery(
    api.analytics.listEntityVisibility,
    isEntitiesPage ? { rangeDays, limit: 80 } : "skip"
  );
  const queueStatus = useQuery(api.analytics.getQueueStatus, {});
  const runs = useQuery(
    api.analytics.listPromptRuns,
    showingResponsesList ? { limit: 200 } : "skip"
  );
  const runGroups = useQuery(
    api.analytics.listRunGroups,
    isRunsPage && !showingRunDetailForRuns && !showingRunGroupDetailForRuns
      ? {
          limit: 200,
        }
      : "skip"
  );
  const sources = useQuery(
    api.analytics.listSources,
    isOverviewPage || isSourcesPage
      ? {
          rangeDays,
          limit: isOverviewPage ? 8 : 80,
        }
      : "skip"
  );
  const promptAnalysis = useQuery(
    api.analytics.getPromptAnalysis,
    promptView === "prompt" && selectedPromptId
      ? { promptId: selectedPromptId, rangeDays }
      : "skip"
  );
  const entities = useQuery(
    api.analytics.listTrackedEntities,
    showingSourcesList || isPromptsPage ? {} : "skip"
  );
  const runDetail = useQuery(
    api.analytics.getPromptRun,
    selectedRunId ? { id: selectedRunId } : "skip"
  );
  const runGroupDetail = useQuery(
    api.analytics.getRunGroup,
    selectedRunGroupId ? { runGroupId: selectedRunGroupId } : "skip"
  );
  const promptAnalyticsScopeKey = showingPromptsList
    ? "prompts:list"
    : showingEntityDetail && selectedEntityId
      ? `entities:${String(selectedEntityId)}:prompts:${rangeDays}`
      : "skip";
  const stablePromptAnalytics = useLastDefinedValue(
    promptAnalytics,
    promptAnalyticsScopeKey
  );
  const stableEntityVisibility = useLastDefinedValue(
    entityVisibility,
    isEntitiesPage ? `entities:${rangeDays}` : "skip"
  );

  const overviewLoading =
    isOverviewPage &&
    (overview === undefined ||
      sources === undefined ||
      queueStatus === undefined);
  const entitiesPageLoading =
    isEntitiesPage && stableEntityVisibility === undefined;
  const promptsPageLoading =
    isPromptsPage &&
    promptView === "list" &&
    (stablePromptAnalytics === undefined ||
      promptGroups === undefined ||
      entities === undefined);
  const providersPageLoading = isProvidersPage && providers === undefined;
  const runsPageLoading =
    isRunsPage &&
    !showingRunDetailForRuns &&
    !showingRunGroupDetailForRuns &&
    runGroups === undefined;
  const responsesPageLoading =
    isResponsesPage && !showingRunDetailForResponses && runs === undefined;
  const sourcesPageLoading =
    isSourcesPage &&
    (sources === undefined || (showingSourcesList && entities === undefined));
  const promptDetailLoading =
    promptView === "prompt" &&
    selectedPromptId !== null &&
    promptAnalysis === undefined;
  const runDetailLoading = selectedRunId !== null && runDetail === undefined;
  const runGroupDetailLoading =
    selectedRunGroupId !== null && runGroupDetail === undefined;
  const pageLoading =
    overviewLoading ||
    entitiesPageLoading ||
    promptsPageLoading ||
    providersPageLoading ||
    runsPageLoading ||
    responsesPageLoading ||
    sourcesPageLoading ||
    promptDetailLoading ||
    runDetailLoading ||
    runGroupDetailLoading;
  const hasData = !!overview && overview.kpis.totalRuns > 0;

  const promptRows = useMemo(
    () =>
      (stablePromptAnalytics ?? []).filter((row) => {
        if (!search) {
          return true;
        }

        return `${row.excerpt} ${row.promptGroupName ?? ""} ${row.entityName ?? ""} ${row.intentCategory} ${row.sentimentLens} ${row.generatedBy} ${row.latestResponseSummary ?? ""} ${(row.topEntities ?? []).join(" ")} ${(row.topSources ?? []).join(" ")}`
          .toLowerCase()
          .includes(search);
      }),
    [stablePromptAnalytics, search]
  );
  const selectedEntityPrompts = useMemo(
    () => (showingEntityDetail ? (stablePromptAnalytics ?? []) : []),
    [showingEntityDetail, stablePromptAnalytics]
  );

  useEffect(() => {
    const handlePopState = () => {
      const next = parseDashboardUrlState();
      setPage(next.page);
      setRangeDays(next.rangeDays);
      setPromptSearch(next.promptSearch);
      setRunStatusFilters(next.runStatusFilters);
      setResponseStatusFilters(next.responseStatusFilters);
      setResponseProviderFilters(next.responseProviderFilters);
      setProviderStateFilters(next.providerStateFilters);
      setProviderSessionFilters(next.providerSessionFilters);
      setSourceTypeFilters(next.sourceTypeFilters);
      setSelectedPromptId(next.selectedPromptId);
      setSelectedRunId(next.selectedRunId);
      setSelectedRunGroupId(next.selectedRunGroupId);
      setSelectedSourceDomain(next.selectedSourceDomain);
      setSelectedEntityId(next.selectedEntityId);
      setRunDetailContext(next.runDetailContext);
      setSourcePromptFilter(null);
    };

    window.addEventListener("popstate", handlePopState);
    return () => {
      window.removeEventListener("popstate", handlePopState);
    };
  }, []);

  useEffect(() => {
    writeDashboardUrlState({
      page,
      rangeDays,
      promptSearch,
      runStatusFilters,
      responseStatusFilters,
      responseProviderFilters,
      providerStateFilters,
      providerSessionFilters,
      sourceTypeFilters,
      selectedPromptId,
      selectedRunId,
      selectedRunGroupId,
      selectedSourceDomain,
      selectedEntityId,
      runDetailContext,
    });
  }, [
    page,
    rangeDays,
    promptSearch,
    runStatusFilters,
    responseStatusFilters,
    responseProviderFilters,
    providerStateFilters,
    providerSessionFilters,
    sourceTypeFilters,
    runDetailContext,
    selectedPromptId,
    selectedRunId,
    selectedRunGroupId,
    selectedSourceDomain,
    selectedEntityId,
  ]);

  useEffect(() => {
    if (promptView !== "list") {
      return;
    }

    if (!promptRows.length) {
      setSelectedPromptId(null);
      if (runDetailContext === "prompts") {
        setSelectedRunId(null);
        setSelectedRunGroupId(null);
        setRunDetailContext(null);
      }
      return;
    }

    if (
      selectedPromptId &&
      promptRows.some((row) => row.id === selectedPromptId)
    ) {
      return;
    }

    setSelectedPromptId(null);
    if (runDetailContext === "prompts") {
      setSelectedRunId(null);
      setSelectedRunGroupId(null);
      setRunDetailContext(null);
    }
  }, [promptRows, promptView, runDetailContext, selectedPromptId]);

  const queueStatusHydratedRef = useRef(false);
  const lastFinishedRunIdRef = useRef<Id<"promptRuns"> | null>(null);
  const latestFinishTimeRef = useRef(0);
  const previousActiveQueueCountRef = useRef(0);
  const queueToastIdRef = useRef<string | number | null>(null);

  useEffect(() => {
    if (!queueStatus) {
      return;
    }

    const activeQueueCount = queueStatus.queuedCount + queueStatus.runningCount;
    const latestFinishedRunId = queueStatus.latestFinishedRun?.id ?? null;
    if (!queueStatusHydratedRef.current) {
      queueStatusHydratedRef.current = true;
      lastFinishedRunIdRef.current = latestFinishedRunId;
      latestFinishTimeRef.current =
        queueStatus.latestFinishedRun?.finishedAt ?? 0;
      previousActiveQueueCountRef.current = activeQueueCount;
      return;
    }

    if (activeQueueCount > 0) {
      queueToastIdRef.current = toast("Runs are processing in the background", {
        description: formatQueueToastMessage(queueStatus),
        duration: Number.POSITIVE_INFINITY,
        ...(queueToastIdRef.current != null
          ? { id: queueToastIdRef.current }
          : {}),
      });
    } else if (queueToastIdRef.current != null) {
      toast.dismiss(queueToastIdRef.current);
      queueToastIdRef.current = null;
    }

    if (
      latestFinishedRunId &&
      latestFinishedRunId !== lastFinishedRunIdRef.current &&
      (queueStatus.latestFinishedRun?.finishedAt ?? 0) >=
        latestFinishTimeRef.current &&
      previousActiveQueueCountRef.current > 0
    ) {
      const label = queueStatus.latestFinishedRun?.runLabel ?? "Run";
      if (queueStatus.latestFinishedRun?.status === "success") {
        toast.success(`${label} completed.`);
      } else if (queueStatus.latestFinishedRun?.status === "blocked") {
        toast.warning(
          `${label} was blocked before a valid response was captured.`
        );
      } else {
        toast.error(`${label} failed.`);
      }
    }

    lastFinishedRunIdRef.current = latestFinishedRunId;
    latestFinishTimeRef.current = Math.max(
      latestFinishTimeRef.current,
      queueStatus.latestFinishedRun?.finishedAt ?? 0
    );
    previousActiveQueueCountRef.current = activeQueueCount;
  }, [queueStatus]);

  const trend = useMemo(() => {
    if (!overview) return [];
    return overview.trendSeries.map((item) => ({
      label: formatDay(item.day),
      citation: item.citationQuality,
      coverage: clamp(
        (item.runCount / Math.max(overview.kpis.totalRuns, 1)) * 100,
        0,
        100
      ),
    }));
  }, [overview]);

  const responseRows = useMemo(
    () =>
      (runs ?? []).filter(
        (run) =>
          run.responseSummary ||
          run.status === "success" ||
          run.status === "failed" ||
          run.status === "blocked" ||
          run.status === "running" ||
          run.status === "queued"
      ),
    [runs]
  );

  const responseProviderFilterOptions = useMemo(
    () =>
      uniqueValues(
        responseRows
          .map((run) => run.providerSlug ?? run.providerName)
          .filter(Boolean)
      )
        .sort((left, right) => left.localeCompare(right))
        .map((value) => {
          const row = responseRows.find(
            (run) => (run.providerSlug ?? run.providerName) === value
          );
          return {
            value,
            label: row?.providerName ?? titleCase(value),
          };
        }),
    [responseRows]
  );

  const filteredProviders = useMemo(
    () =>
      (providers ?? []).filter((provider) => {
        const state = toProviderStateFilterValue(provider);
        const session = toProviderSessionFilterValue(provider);
        if (
          providerStateFilters.length > 0 &&
          !providerStateFilters.includes(state)
        ) {
          return false;
        }
        if (
          providerSessionFilters.length > 0 &&
          !providerSessionFilters.includes(session)
        ) {
          return false;
        }
        if (!search) {
          return true;
        }

        return `${provider.name} ${provider.slug} ${provider.channelName ?? ""} ${provider.channelSlug ?? ""} ${provider.url}`
          .toLowerCase()
          .includes(search);
      }),
    [providerSessionFilters, providerStateFilters, providers, search]
  );

  const sourceTypeFilterOptions = useMemo(
    () =>
      uniqueValues([
        ...(sources?.items ?? []).map((source) => source.type),
        ...sourceTypeFilters,
      ])
        .filter(Boolean)
        .sort((left, right) => left.localeCompare(right))
        .map((value) => ({
          value,
          label: titleCase(value),
        })),
    [sourceTypeFilters, sources?.items]
  );

  const filteredSources = useMemo(
    () =>
      (sources?.items ?? []).filter((source) => {
        if (
          sourceTypeFilters.length > 0 &&
          !sourceTypeFilters.includes(source.type)
        ) {
          return false;
        }
        if (!search) {
          return true;
        }

        return `${source.domain} ${source.type} ${(source.latestResponses ?? [])
          .map(
            (response) =>
              `${response.promptExcerpt} ${response.providerName} ${response.responseSummary}`
          )
          .join(" ")}`
          .toLowerCase()
          .includes(search);
      }),
    [search, sourceTypeFilters, sources?.items]
  );

  const kpis = useMemo(
    () => mapKpis(overview, sources?.meta.totalDomains),
    [overview, sources?.meta.totalDomains]
  );
  const selectedSource = useMemo(
    () =>
      selectedSourceDomain
        ? (sources?.items ?? []).find(
            (source) => source.domain === selectedSourceDomain
          )
        : undefined,
    [selectedSourceDomain, sources?.items]
  );

  const selectedEntity = useMemo(
    () =>
      selectedEntityId
        ? (stableEntityVisibility?.entities ?? []).find(
            (entity) => entity._id === selectedEntityId
          )
        : undefined,
    [selectedEntityId, stableEntityVisibility?.entities]
  );

  const selectedEntityMentions = useMemo(
    () =>
      selectedEntityId
        ? (stableEntityVisibility?.recentMentions ?? []).filter(
            (mention) => mention.entityId === selectedEntityId
          )
        : [],
    [selectedEntityId, stableEntityVisibility?.recentMentions]
  );

  const recentRuns = useMemo(
    () =>
      (overview?.recentRuns ?? []).map((run) => ({
        id: String(run._id),
        promptExcerpt: run.promptExcerpt,
        providerName: run.providerName,
        status: run.status,
        startedAt: run.startedAt,
        finishedAt: run.finishedAt,
        latencyMs: run.latencyMs,
        sourceCount: run.sourceCount,
        citationCount: run.citationCount,
      })),
    [overview?.recentRuns]
  );

  const navigatePage = (nextPage: PageKey) => {
    if (page !== nextPage) setPromptSearch("");
    setPage(nextPage);
    setPromptCreateOpen(false);
    setPromptEditOpen(false);
    setSelectedPromptId(null);
    setSelectedRunId(null);
    setSelectedRunGroupId(null);
    setSelectedSourceDomain(null);
    setSelectedEntityId(null);
    setRunDetailContext(null);
    setSourcePromptFilter(null);
  };

  const openPrompt = (promptId: Id<"prompts"> | null) => {
    setPage("prompts");
    setPromptCreateOpen(false);
    setPromptEditOpen(false);
    setSelectedPromptId(promptId);
    setSelectedRunId(null);
    setSelectedRunGroupId(null);
    setSelectedSourceDomain(null);
    setSelectedEntityId(null);
    setRunDetailContext(null);
    setSourcePromptFilter(null);
  };

  const openRunFromPromptDetail = (runId: Id<"promptRuns"> | null) => {
    setSelectedRunId(runId);
    setSelectedRunGroupId(null);
    setRunDetailContext(runId ? "prompts" : null);
  };

  const openRunGroupFromPromptDetail = (runGroupId: string | null) => {
    setPage("runs");
    setSelectedPromptId(null);
    setSelectedRunId(null);
    setSelectedRunGroupId(runGroupId);
    setSelectedSourceDomain(null);
    setSelectedEntityId(null);
    setRunDetailContext(runGroupId ? "runs" : null);
    setSourcePromptFilter(null);
  };

  const openRunGroup = (runGroupId: string | null) => {
    setPage("runs");
    setSelectedRunId(null);
    setSelectedRunGroupId(runGroupId);
    setSelectedSourceDomain(null);
    setSelectedEntityId(null);
    setRunDetailContext(runGroupId ? "runs" : null);
    setSourcePromptFilter(null);
  };

  const openGlobalRunDetail = (
    nextPage: "runs" | "responses",
    runId: Id<"promptRuns"> | null
  ) => {
    setPage(nextPage);
    setSelectedRunId(runId);
    setSelectedRunGroupId(null);
    setSelectedSourceDomain(null);
    setSelectedEntityId(null);
    setRunDetailContext(runId ? nextPage : null);
    setSourcePromptFilter(null);
  };

  const openSourcesForPrompt = (
    promptId: Id<"prompts">,
    promptExcerpt: string
  ) => {
    setPage("sources");
    setPromptCreateOpen(false);
    setSelectedPromptId(null);
    setSelectedRunId(null);
    setSelectedRunGroupId(null);
    setSelectedSourceDomain(null);
    setSelectedEntityId(null);
    setRunDetailContext(null);
    setSourcePromptFilter({ promptId, promptExcerpt });
  };

  const openSource = (domain: string | null) => {
    setPage("sources");
    setPromptCreateOpen(false);
    setPromptEditOpen(false);
    setSelectedPromptId(null);
    setSelectedRunId(null);
    setSelectedRunGroupId(null);
    setSelectedSourceDomain(domain);
    setSelectedEntityId(null);
    setRunDetailContext(null);
    setSourcePromptFilter(null);
  };

  const openEntity = (entityId: Id<"trackedEntities"> | null) => {
    setPage("entities");
    setPromptCreateOpen(false);
    setPromptEditOpen(false);
    setSelectedPromptId(null);
    setSelectedRunId(null);
    setSelectedRunGroupId(null);
    setSelectedSourceDomain(null);
    setSelectedEntityId(entityId);
    setRunDetailContext(null);
    setSourcePromptFilter(null);
  };

  const openPromptsForEntity = (entity: {
    name: string;
    _id?: Id<"trackedEntities">;
  }) => {
    setPage("prompts");
    setPromptSearch(entity.name);
    setPromptCreateOpen(false);
    setPromptEditOpen(false);
    setSelectedPromptId(null);
    setSelectedRunId(null);
    setSelectedRunGroupId(null);
    setSelectedSourceDomain(null);
    setSelectedEntityId(entity._id ?? null);
    setRunDetailContext(null);
    setSourcePromptFilter(null);
  };

  const handleCreateTrackedEntityWithPromptGeneration = async (args: {
    name: string;
    kind: TrackedKind;
    aliases?: string[];
    ownedDomains?: string[];
    websiteUrl?: string;
    researchSummary?: string;
  }) => {
    return await createTrackedEntityWithPromptGeneration(args);
  };

  const openRuns = (filters: RunStatusFilterValue[] = []) => {
    setPromptSearch("");
    setRunStatusFilters(filters);
    navigatePage("runs");
  };

  const handleRetryRuns = async (runIds: Array<Id<"promptRuns">>) => {
    const results = await Promise.allSettled(
      runIds.map((runId) => retryPromptRun({ runId }))
    );
    const queued = results.flatMap((result) =>
      result.status === "fulfilled" ? [result.value.runId] : []
    );
    const failure = results.find((result) => result.status === "rejected");
    if (queued.length === 0) {
      toast.error("Couldn’t queue the retry.", {
        description: errorMessage(failure?.reason),
      });
      return;
    }

    const notify = failure ? toast.warning : toast.success;
    notify(
      failure
        ? `${queued.length} of ${results.length} retries queued.`
        : queued.length === 1
          ? "Retry queued."
          : `${queued.length} retries queued.`,
      {
        description: failure ? errorMessage(failure.reason) : undefined,
        action:
          queued.length === 1
            ? {
                label: "View retry",
                onClick: () => openGlobalRunDetail("runs", queued[0]),
              }
            : { label: "View runs", onClick: () => openRuns() },
      }
    );
  };

  const handleRetryRun = (runId: Id<"promptRuns">) => handleRetryRuns([runId]);

  const handleCancelRuns = async (runIds: Array<Id<"promptRuns">>) => {
    try {
      await Promise.all(runIds.map((runId) => cancelPromptRun({ runId })));
    } catch (error) {
      toast.error("Couldn’t cancel every selected run.", {
        description: errorMessage(error),
      });
      return;
    }
    toast.success(
      runIds.length === 1
        ? "Run cancelled."
        : `${runIds.length} queued runs cancelled.`
    );
  };

  const handleCancelRun = async (runId: Id<"promptRuns">) => {
    await handleCancelRuns([runId]);
  };

  const handleDeleteRuns = async (runIds: Array<Id<"promptRuns">>) => {
    try {
      await Promise.all(runIds.map((runId) => deletePromptRun({ runId })));
    } catch (error) {
      toast.error("Couldn’t delete every selected run.", {
        description: errorMessage(error),
      });
      return;
    }
    toast.success(
      runIds.length === 1
        ? "Queued run deleted."
        : `${runIds.length} queued runs deleted.`
    );
    if (selectedRunId && runIds.includes(selectedRunId)) {
      setSelectedRunId(null);
      setRunDetailContext(null);
    }
  };

  const handleDeleteRun = async (runId: Id<"promptRuns">) => {
    await handleDeleteRuns([runId]);
  };

  const promptActionPrompt =
    promptView === "prompt" && promptAnalysis ? promptAnalysis.prompt : null;

  const openPromptEditDialog = () => {
    if (!promptActionPrompt) {
      return;
    }
    setPromptEditText(promptActionPrompt.promptText);
    setPromptEditForm(promptEditFormFor(promptActionPrompt));
    setPromptEditOpen(true);
  };

  const handleSavePromptEdit = async () => {
    if (!promptActionPrompt) {
      return;
    }

    const promptText = promptEditText.trim();
    if (!promptText) {
      toast.error("Prompt text is required.");
      return;
    }

    try {
      await updatePrompt({
        id: promptActionPrompt._id,
        promptText,
        entityId: promptEditForm.entityId ?? null,
        promptGroupId: promptEditForm.promptGroupId ?? null,
        intentCategory: promptEditForm.intentCategory,
        sentimentLens: promptEditForm.sentimentLens,
        funnelStage: promptEditForm.funnelStage ?? null,
        audience: promptEditForm.audience.trim() || null,
        topic: promptEditForm.topic.trim() || null,
        priority: promptEditForm.priority ?? null,
        generatedBy: promptEditForm.generatedBy,
        generationRationale: promptEditForm.generationRationale.trim() || null,
        sourceUrls: parseSourceUrls(promptEditForm.sourceUrlsText),
        active: promptEditForm.active,
      });
      setPromptEditOpen(false);
      toast.success("Prompt updated.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const handleRunPrompt = async () => {
    if (!promptActionPrompt) {
      return;
    }

    try {
      const result = await triggerSelectedPromptsNow({
        promptIds: [promptActionPrompt._id],
        label: promptActionLabel(promptActionPrompt),
        browserEngine: "camoufox",
      });
      toast.success(
        result.queuedCount === 1
          ? "Run queued."
          : `Run queued across ${result.queuedCount} providers.`
      );
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const handleDeletePrompt = async () => {
    if (!promptActionPrompt) {
      return;
    }

    try {
      await deletePrompt({ id: promptActionPrompt._id });
      setPromptEditOpen(false);
      toast.success("Prompt deleted.");
      openPrompt(null);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const breadcrumbs: SiteHeaderBreadcrumb[] = (() => {
    if (page === "prompts") {
      const items: SiteHeaderBreadcrumb[] = [
        {
          label: "Prompts",
          description:
            promptView === "list" ? PAGE_DESCRIPTIONS.prompts : undefined,
          onClick: promptView !== "list" ? () => openPrompt(null) : undefined,
        },
      ];

      if (promptView === "response") {
        items.push({
          label:
            runDetail?.prompt?.excerpt ??
            runDetail?.run.promptExcerpt ??
            "Response",
          description: DETAIL_DESCRIPTIONS.response,
        });
        return items;
      }

      if (promptView !== "list" && promptAnalysis?.prompt.excerpt) {
        items.push({
          label: promptAnalysis.prompt.excerpt,
          description: DETAIL_DESCRIPTIONS.prompt,
        });
      }

      return items;
    }

    if (showingRunGroupDetailForRuns) {
      return [
        { label: "Runs", onClick: () => openRunGroup(null) },
        {
          label:
            runGroupDetail?.prompt?.excerpt ??
            runGroupDetail?.group.promptExcerpt ??
            "Run group",
          description: DETAIL_DESCRIPTIONS.runGroup,
        },
      ];
    }

    if (showingRunDetailForRuns) {
      return [
        { label: "Runs", onClick: () => openRunGroup(null) },
        {
          label: runDetail?.run.promptExcerpt ?? "Run",
          description: DETAIL_DESCRIPTIONS.run,
        },
      ];
    }

    if (showingRunDetailForResponses) {
      return [
        {
          label: "Responses",
          onClick: () => openGlobalRunDetail("responses", null),
        },
        {
          label: runDetail?.run.promptExcerpt ?? "Response",
          description: DETAIL_DESCRIPTIONS.response,
        },
      ];
    }

    if (showingSourceDetail) {
      return [
        {
          label: "Sources",
          onClick: () => openSource(null),
        },
        {
          label: selectedSource?.domain ?? selectedSourceDomain ?? "Source",
          description: DETAIL_DESCRIPTIONS.source,
        },
      ];
    }

    if (showingEntityDetail) {
      return [
        {
          label: "Entities",
          onClick: () => openEntity(null),
        },
        {
          label: selectedEntity?.name ?? "Entity",
          description: DETAIL_DESCRIPTIONS.entity,
        },
      ];
    }

    return [
      {
        label: page.charAt(0).toUpperCase() + page.slice(1),
        description: PAGE_DESCRIPTIONS[page],
      },
    ];
  })();

  const headerSearchPlaceholder = showingRunsList
    ? "Search runs..."
    : showingResponsesList
      ? "Search responses..."
      : isProvidersPage
        ? "Search providers..."
        : showingSourcesList
          ? "Search sources..."
          : showingEntitiesList
            ? "Search entities..."
            : "Search prompts...";
  const headerSearchLabel = showingRunsList
    ? "Search runs"
    : showingResponsesList
      ? "Search responses"
      : isProvidersPage
        ? "Search providers"
        : showingSourcesList
          ? "Search sources"
          : showingEntitiesList
            ? "Search entities"
            : "Search prompts";

  const headerAction = (() => {
    if (showingEntitiesList) {
      return (
        <Button
          type="button"
          aria-label="New entity"
          className="px-2 sm:px-2.5"
          onClick={() => setEntityCreateOpen(true)}
        >
          <Plus data-icon="inline-start" />
          <span aria-hidden="true" className="hidden sm:inline">
            New entity
          </span>
        </Button>
      );
    }

    if (showingPromptsList) {
      return (
        <Button
          type="button"
          aria-label="New prompt"
          className="px-2 sm:px-2.5"
          onClick={() => setPromptCreateOpen(true)}
        >
          <Plus data-icon="inline-start" />
          <span aria-hidden="true" className="hidden sm:inline">
            New prompt
          </span>
        </Button>
      );
    }

    if (isPromptsPage && promptView === "prompt" && promptActionPrompt) {
      return (
        <PromptDetailHeaderActions
          prompt={promptActionPrompt}
          onEdit={openPromptEditDialog}
          onRun={() => {
            void handleRunPrompt();
          }}
          onDelete={() => {
            void handleDeletePrompt();
          }}
        />
      );
    }

    if (showingRunGroupDetailForRuns && runGroupDetail) {
      return (
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            openPrompt(
              runGroupDetail.prompt?._id ?? runGroupDetail.group.promptId
            )
          }
        >
          Open prompt
          <ArrowUpRight data-icon="inline-end" />
        </Button>
      );
    }

    if (showingResponsesList) {
      return (
        <ListFilterDropdown
          label="Filter responses"
          groups={[
            {
              label: "Status",
              values: responseStatusFilters,
              options: RESPONSE_STATUS_FILTER_OPTIONS,
              onValuesChange: (values) =>
                setResponseStatusFilters(values as ResponseStatusFilterValue[]),
            },
            {
              label: "Provider",
              values: responseProviderFilters,
              options: responseProviderFilterOptions,
              onValuesChange: setResponseProviderFilters,
            },
          ]}
        />
      );
    }

    if (isProvidersPage) {
      return (
        <ListFilterDropdown
          label="Filter providers"
          groups={[
            {
              label: "State",
              values: providerStateFilters,
              options: PROVIDER_STATE_FILTER_OPTIONS,
              onValuesChange: (values) =>
                setProviderStateFilters(values as ProviderStateFilterValue[]),
            },
            {
              label: "Session",
              values: providerSessionFilters,
              options: PROVIDER_SESSION_FILTER_OPTIONS,
              onValuesChange: (values) =>
                setProviderSessionFilters(
                  values as ProviderSessionFilterValue[]
                ),
            },
          ]}
        />
      );
    }

    if (showingSourcesList) {
      return (
        <ListFilterDropdown
          label="Filter sources"
          groups={[
            {
              label: "Type",
              values: sourceTypeFilters,
              options: sourceTypeFilterOptions,
              onValuesChange: setSourceTypeFilters,
            },
          ]}
          actions={[
            {
              label: "Manage tracked entities",
              icon: <ListChecks />,
              meta: String(entities?.length ?? 0),
              onSelect: () => setTrackedEntitiesOpen(true),
            },
          ]}
        />
      );
    }

    return undefined;
  })();

  return (
    <TooltipProvider>
      <SidebarProvider
        style={
          {
            "--sidebar-width": "16rem",
          } as React.CSSProperties
        }
      >
        <AppSidebar page={page} onPage={navigatePage} />
        <SidebarInset className="min-w-0">
          <SiteHeader
            searchValue={showHeaderSearch ? promptSearch : undefined}
            onSearchValue={showHeaderSearch ? setPromptSearch : undefined}
            searchPlaceholder={headerSearchPlaceholder}
            searchLabel={headerSearchLabel}
            action={
              isOverviewPage ||
              isEntitiesPage ||
              isSourcesPage ||
              (isPromptsPage && promptView === "prompt") ? (
                <>
                  <Select
                    value={String(rangeDays)}
                    onValueChange={(value) => setRangeDays(Number(value))}
                  >
                    <SelectTrigger aria-label="Reporting period" size="sm">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {REPORT_RANGES.map((days) => (
                        <SelectItem key={days} value={String(days)}>
                          Last {days} days
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {headerAction}
                </>
              ) : (
                headerAction
              )
            }
            breadcrumbs={breadcrumbs}
          />

          {promptActionPrompt ? (
            <Dialog open={promptEditOpen} onOpenChange={setPromptEditOpen}>
              <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
                <DialogHeader>
                  <DialogTitle>Edit prompt</DialogTitle>
                  <DialogDescription>
                    Update the question and categorisation used for future runs.
                  </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4">
                  <div className="flex flex-col gap-2">
                    <Label htmlFor="prompt-edit-text">Prompt text</Label>
                    <Textarea
                      id="prompt-edit-text"
                      value={promptEditText}
                      onChange={(event) =>
                        setPromptEditText(event.target.value)
                      }
                      rows={6}
                    />
                  </div>
                  <PromptCategorisationFields
                    value={promptEditForm}
                    entities={entities ?? []}
                    promptGroups={promptGroups ?? []}
                    onChange={setPromptEditForm}
                  />
                </div>
                <DialogFooter>
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => setPromptEditOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    onClick={() => void handleSavePromptEdit()}
                  >
                    Save changes
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          ) : null}

          {showingSourcesList ? (
            <TrackedEntitiesSheet
              open={trackedEntitiesOpen}
              onOpenChange={setTrackedEntitiesOpen}
              entities={entities ?? []}
              newEntityName={newEntityName}
              onNewEntityName={setNewEntityName}
              newEntityDomain={newEntityDomain}
              onNewEntityDomain={setNewEntityDomain}
              onCreateEntity={async (args) => {
                const result =
                  await handleCreateTrackedEntityWithPromptGeneration({
                    ...args,
                    websiteUrl: args.ownedDomains?.[0],
                  });
                return result.entityId;
              }}
              onUpdateEntity={updateTrackedEntity}
              onDeleteEntity={deleteTrackedEntity}
            />
          ) : null}

          <div className="flex min-w-0 flex-1 flex-col">
            {pageLoading ? (
              <div className="flex flex-col gap-2 px-4 pt-4 lg:px-6">
                <StatusBanner text="Loading analytics data..." />
              </div>
            ) : null}

            {page === "overview" ? (
              <OverviewPage
                loading={overviewLoading}
                hasData={hasData}
                kpis={kpis}
                trend={trend}
                overview={overview}
                sources={sources?.items ?? []}
                recentRuns={recentRuns}
                activeRunCount={
                  (queueStatus?.queuedCount ?? 0) +
                  (queueStatus?.runningCount ?? 0)
                }
                onOpenRuns={openRuns}
                onOpenPrompts={() => navigatePage("prompts")}
                onOpenRun={(runId) =>
                  openGlobalRunDetail("runs", runId as Id<"promptRuns">)
                }
                onOpenPrompt={(promptId) =>
                  openPrompt(promptId as Id<"prompts">)
                }
              />
            ) : null}

            {page === "entities" ? (
              showingEntityDetail ? (
                <EntityDetailPage
                  loading={entitiesPageLoading}
                  entity={selectedEntity}
                  mentions={selectedEntityMentions}
                  prompts={selectedEntityPrompts}
                  promptsLoading={stablePromptAnalytics === undefined}
                  selectedPromptId={selectedPromptId}
                  onOpenRun={(runId) => openGlobalRunDetail("responses", runId)}
                  onOpenPrompt={openPrompt}
                  onOpenPrompts={openPromptsForEntity}
                  onUpdateEntity={updateTrackedEntity}
                />
              ) : (
                <EntitiesPage
                  loading={entitiesPageLoading}
                  data={stableEntityVisibility}
                  searchValue={promptSearch}
                  createOpen={entityCreateOpen}
                  onCreateOpenChange={setEntityCreateOpen}
                  onCreateEntity={handleCreateTrackedEntityWithPromptGeneration}
                  onUpdateEntity={updateTrackedEntity}
                  onDeleteEntity={deleteTrackedEntity}
                  onQueueEntityPromptGeneration={queueEntityPromptGeneration}
                  onTriggerEntityPromptsNow={triggerEntityPromptsNow}
                  onOpenPromptsForEntity={openPromptsForEntity}
                  onOpenEntity={(entity) => openEntity(entity._id)}
                  onOpenRun={(runId) => openGlobalRunDetail("responses", runId)}
                />
              )
            ) : null}

            {page === "prompts" ? (
              <>
                {promptView === "list" ? (
                  <PromptsPage
                    loading={promptsPageLoading}
                    searchValue={promptSearch}
                    onSearchValue={setPromptSearch}
                    rows={promptRows}
                    promptGroups={promptGroups ?? []}
                    entities={entities ?? []}
                    providers={providers ?? []}
                    contextEntityId={selectedEntityId}
                    selectedPromptId={selectedPromptId}
                    onSelectPrompt={openPrompt}
                    createOpen={promptCreateOpen}
                    onCreateOpenChange={setPromptCreateOpen}
                    onCreatePrompt={createPrompt}
                    onUpdatePrompt={updatePrompt}
                    onDeletePrompt={deletePrompt}
                    onTriggerSelectedNow={triggerSelectedPromptsNow}
                    onTriggerPromptGroupNow={triggerPromptGroupNow}
                    onQueueEntityPromptGeneration={queueEntityPromptGeneration}
                  />
                ) : null}
                {promptView === "prompt" ? (
                  <PromptDetailPage
                    loading={promptDetailLoading}
                    promptAnalysis={promptAnalysis}
                    selectedRunId={selectedRunId}
                    onOpenRun={openRunFromPromptDetail}
                    onOpenRunGroup={openRunGroupFromPromptDetail}
                  />
                ) : null}
                {promptView === "response" ? (
                  <ResponseDetailPage
                    loading={runDetailLoading}
                    runDetail={runDetail}
                    onRetryRun={handleRetryRun}
                    onAnalyze={handleAnalyze}
                    onCancelRun={handleCancelRun}
                    onDeleteRun={handleDeleteRun}
                  />
                ) : null}
              </>
            ) : null}

            {page === "runs" ? (
              showingRunGroupDetailForRuns ? (
                <RunGroupDetailPage
                  loading={runGroupDetailLoading}
                  runGroupDetail={runGroupDetail}
                  onRetryRuns={handleRetryRuns}
                  onOpenRun={(runId) => openGlobalRunDetail("runs", runId)}
                  onOpenSourcesForPrompt={openSourcesForPrompt}
                />
              ) : showingRunDetailForRuns ? (
                <ResponseDetailPage
                  loading={runDetailLoading}
                  runDetail={runDetail}
                  onRetryRun={handleRetryRun}
                  onAnalyze={handleAnalyze}
                  onCancelRun={handleCancelRun}
                  onDeleteRun={handleDeleteRun}
                  onOpenPrompt={
                    runDetail?.run.promptId
                      ? () => openPrompt(runDetail.run.promptId)
                      : undefined
                  }
                />
              ) : (
                <RunsPage
                  loading={runsPageLoading}
                  groups={runGroups ?? []}
                  searchValue={promptSearch}
                  statusFilters={runStatusFilters}
                  onStatusFiltersChange={setRunStatusFilters}
                  selectedRunGroupId={selectedRunGroupId}
                  onOpenRun={(runId) => openGlobalRunDetail("runs", runId)}
                  onOpenRunGroup={openRunGroup}
                  onOpenPrompt={openPrompt}
                  onOpenPrompts={() => navigatePage("prompts")}
                  onRetryRuns={handleRetryRuns}
                  onCancelRuns={handleCancelRuns}
                  onDeleteRuns={handleDeleteRuns}
                />
              )
            ) : null}

            {page === "responses" ? (
              showingRunDetailForResponses ? (
                <ResponseDetailPage
                  loading={runDetailLoading}
                  runDetail={runDetail}
                  onRetryRun={handleRetryRun}
                  onAnalyze={handleAnalyze}
                  onCancelRun={handleCancelRun}
                  onDeleteRun={handleDeleteRun}
                  onOpenPrompt={
                    runDetail?.run.promptId
                      ? () => openPrompt(runDetail.run.promptId)
                      : undefined
                  }
                />
              ) : (
                <ResponsesPage
                  loading={responsesPageLoading}
                  runs={responseRows}
                  searchValue={promptSearch}
                  statusFilters={responseStatusFilters}
                  providerFilters={responseProviderFilters}
                  providers={providers ?? []}
                  selectedRunId={selectedRunId}
                  onOpenRun={(runId) => openGlobalRunDetail("responses", runId)}
                  onOpenPrompt={openPrompt}
                  onRetryRun={handleRetryRun}
                  onCancelRun={handleCancelRun}
                  onDeleteRun={handleDeleteRun}
                  onTriggerSelectedNow={triggerSelectedPromptsNow}
                />
              )
            ) : null}

            {page === "providers" ? (
              <ProvidersPage
                loading={providersPageLoading}
                providers={filteredProviders}
                onUpdateProvider={updateProvider}
              />
            ) : null}

            {page === "sources" ? (
              showingSourceDetail ? (
                <SourceDetailPage
                  loading={sourcesPageLoading}
                  source={selectedSource}
                  onOpenRun={(runId) => openGlobalRunDetail("responses", runId)}
                />
              ) : (
                <SourcesPage
                  loading={sourcesPageLoading}
                  sources={filteredSources}
                  onOpenSource={openSource}
                  promptFilter={sourcePromptFilter}
                  onPromptFilterClear={() => setSourcePromptFilter(null)}
                />
              )
            ) : null}
          </div>
        </SidebarInset>
      </SidebarProvider>
    </TooltipProvider>
  );
}

type Kpi = { label: string; value: string; delta: string; tone: Tone };

function mapKpis(
  overview:
    | {
        kpis: {
          citationQuality?: number;
          deltaCitationQuality?: number;
          runSuccessRate?: number;
          totalRuns: number;
          totalCitations: number;
        };
        recentRuns: Array<{ startedAt: number }>;
      }
    | undefined,
  totalDomains: number | undefined
): Kpi[] {
  if (!overview) return [];
  return [
    {
      label: "Finished runs",
      value: String(overview.kpis.totalRuns),
      delta:
        overview.recentRuns[0] !== undefined
          ? formatFreshness(overview.recentRuns[0].startedAt)
          : "No recent run",
      tone: "neutral",
    },
    {
      label: "Citation quality",
      value:
        overview.kpis.citationQuality !== undefined
          ? `${Math.round(overview.kpis.citationQuality)} / 100`
          : "-",
      delta: formatDelta(overview.kpis.deltaCitationQuality),
      tone: trendTone(overview.kpis.deltaCitationQuality),
    },
    {
      label: "Source coverage",
      value: `${totalDomains ?? 0} domains`,
      delta: `${overview.kpis.totalCitations} citations`,
      tone: "neutral",
    },
    {
      label: "Run health",
      value: formatPercent(overview.kpis.runSuccessRate),
      delta: `${overview.kpis.totalRuns} total`,
      tone:
        overview.kpis.runSuccessRate !== undefined &&
        overview.kpis.runSuccessRate >= 90
          ? "positive"
          : "negative",
    },
  ];
}

function formatQueueToastMessage(queueStatus: {
  queuedCount: number;
  runningCount: number;
}) {
  if (queueStatus.runningCount > 0 && queueStatus.queuedCount > 0) {
    return `${formatRunCount(queueStatus.runningCount)} running, ${formatRunCount(queueStatus.queuedCount)} queued. You can keep using OpenPeec.`;
  }
  if (queueStatus.runningCount > 0) {
    return `${formatRunCount(queueStatus.runningCount)} running. You can keep using OpenPeec.`;
  }
  return `${formatRunCount(queueStatus.queuedCount)} queued. You can keep using OpenPeec.`;
}

function formatRunCount(count: number) {
  return `${count} run${count === 1 ? "" : "s"}`;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function formatPercent(value: number | undefined): string {
  if (value === undefined) return "-";
  return `${Math.round(value)}%`;
}

function formatDelta(value: number | undefined): string {
  if (value === undefined) return "No baseline";
  if (Math.abs(value) < 0.1) return "Flat";
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}`;
}

function trendTone(value: number | undefined): Tone {
  if (value === undefined || Math.abs(value) < 0.1) return "neutral";
  return value > 0 ? "positive" : "negative";
}

function formatDay(key: string): string {
  const date = new Date(key);
  if (Number.isNaN(date.getTime())) return key;
  return date.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

function formatFreshness(timestamp: number): string {
  const minutes = Math.max(1, Math.round((Date.now() - timestamp) / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}
