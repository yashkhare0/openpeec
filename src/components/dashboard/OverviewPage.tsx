import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { TooltipText } from "@/components/ui/tooltip-text";
import { cn } from "@/lib/utils";
import { statusTone, type StatusTone } from "@/lib/statusTone";
import { Eyebrow } from "@/components/ui/eyebrow";
import { KpiCards } from "./components/KpiCards";
import { EmptyState, InlineEmpty } from "./components/EmptyState";
import { clickableTableRowClassName } from "./components/InfoTooltip";
import {
  DashboardCardSkeleton,
  DashboardTableCardSkeleton,
} from "./components/LoadingState";
import { TrendChart } from "./components/TrendChart";
import type { RunStatusFilterValue } from "./run-status-filters";
import { needsRetry } from "./run-issues";

type Tone = "positive" | "negative" | "neutral";
type TrendPoint = {
  label: string;
  citation?: number;
  coverage: number;
};

type OverviewRun = {
  id: string;
  promptExcerpt: string;
  providerName: string;
  status: string;
  startedAt: number;
  finishedAt?: number;
  latencyMs?: number;
  sourceCount?: number;
  citationCount: number;
};

function formatPercent(value: number | undefined): string {
  if (value === undefined) return "-";
  return `${Math.round(value)}%`;
}

export function OverviewPage({
  loading,
  hasData,
  kpis,
  trend,
  overview,
  sources,
  recentRuns,
  activeRunCount = 0,
  onOpenRuns,
  onOpenPrompts,
  onOpenRun,
  onOpenPrompt,
}: {
  loading: boolean;
  hasData: boolean;
  kpis: Array<{ label: string; value: string; delta: string; tone: Tone }>;
  trend: TrendPoint[];
  overview:
    | {
        providerComparison?: Array<{
          provider: string;
          attempts: number;
          blocked: number;
          failed: number;
          runCount: number;
          citationQuality?: number;
        }>;
        entityLeaderboard?: Array<{
          name: string;
          kind: string;
          mentionCount: number;
          responseCount: number;
        }>;
        promptComparison: Array<{
          promptId: string;
          excerpt: string;
          providerName: string;
          responseCount: number;
          latestStatus: string;
          latestResponseSummary: string;
          sourceDiversity: number;
          responseDrift?: number;
          topEntity?: string;
        }>;
      }
    | undefined;
  sources: Array<{
    domain: string;
    type: string;
    usedShare: number;
    avgCitationsPerRun: number;
    avgQualityScore: number | undefined;
  }>;
  recentRuns: OverviewRun[];
  activeRunCount?: number;
  onOpenRuns?: (filters?: RunStatusFilterValue[]) => void;
  onOpenPrompts?: () => void;
  onOpenRun?: (runId: string) => void;
  onOpenPrompt?: (promptId: string) => void;
}) {
  if (!loading && !hasData) {
    return (
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          {activeRunCount > 0 ? (
            <EmptyState
              title="Waiting for results"
              description={`${activeRunCount} provider ${activeRunCount === 1 ? "run is" : "runs are"} queued or running. Results will appear here automatically.`}
              actionLabel="Track runs"
              onAction={onOpenRuns ? () => onOpenRuns() : undefined}
            />
          ) : (
            <EmptyState
              title="No recent results"
              description="Choose a longer reporting period to see older results, or run a prompt to collect new answers."
              actionLabel="Open prompts"
              onAction={onOpenPrompts}
            />
          )}
        </div>
      </div>
    );
  }

  const recentIssues = recentRuns.slice(0, 4).filter(needsRetry).length;
  const providers =
    overview?.providerComparison?.filter((row) => row.attempts > 0) ?? [];
  const answers = providers.reduce((sum, row) => sum + row.runCount, 0);
  const leaders = overview?.entityLeaderboard ?? [];
  return (
    <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
      <div className="space-y-4 px-4 lg:px-6">
        <KpiCards kpis={kpis} loading={loading} />

        {!loading && providers.length > 0 && (
          <div className="grid gap-4 xl:grid-cols-2">
            <Card className="min-w-0 shadow-none">
              <CardHeader>
                <CardTitle>Provider results</CardTitle>
              </CardHeader>
              <CardContent>
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Provider</TableHead>
                      <TableHead className="text-right">
                        Answers / runs
                      </TableHead>
                      <TableHead className="text-right">Blocked</TableHead>
                      <TableHead className="text-right">Failed</TableHead>
                      <TableHead className="text-right">
                        Citation score
                      </TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {providers.map((row) => (
                      <TableRow key={row.provider} className="tabular-nums">
                        <TableCell className="font-medium">
                          {row.provider}
                        </TableCell>
                        <TableCell className="text-right">
                          {row.runCount} / {row.attempts}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right",
                            row.blocked > 0 && "text-warning"
                          )}
                        >
                          {row.blocked}
                        </TableCell>
                        <TableCell
                          className={cn(
                            "text-right",
                            row.failed > 0 && "text-destructive"
                          )}
                        >
                          {row.failed}
                        </TableCell>
                        <TableCell className="text-right">
                          {row.citationQuality === undefined
                            ? "—"
                            : Math.round(row.citationQuality)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </CardContent>
            </Card>
            <Card className="min-w-0 shadow-none">
              <CardHeader>
                <CardTitle>Most mentioned</CardTitle>
              </CardHeader>
              <CardContent>
                {leaders.length ? (
                  <Table>
                    <TableHeader>
                      <TableRow>
                        <TableHead>Entity</TableHead>
                        <TableHead className="text-right">Mentions</TableHead>
                        <TableHead className="text-right">Answers</TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {leaders.slice(0, 5).map((row, index) => (
                        <TableRow key={index} className="tabular-nums">
                          <TableCell className="font-medium wrap-anywhere whitespace-normal">
                            {row.name}
                          </TableCell>
                          <TableCell className="text-right">
                            {row.mentionCount}
                          </TableCell>
                          <TableCell className="text-right">
                            {row.responseCount} / {answers}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                ) : (
                  <InlineEmpty
                    text={
                      answers
                        ? "No mentions available yet. Open an answer to check its analysis."
                        : "No answers captured in this period."
                    }
                  />
                )}
              </CardContent>
            </Card>
          </div>
        )}

        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.7fr)_minmax(0,1fr)]">
          <TrendChart trend={trend} loading={loading} />

          {loading ? (
            <DashboardCardSkeleton
              titleWidth="w-28"
              showDescription={false}
              contentClassName="space-y-6"
            >
              <div className="space-y-3">
                <div className="bg-muted/60 h-3 w-20 animate-pulse rounded-sm" />
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div
                      key={`domains-${index}`}
                      className="grid grid-cols-[minmax(0,1fr)_80px] gap-3"
                    >
                      <div className="space-y-2">
                        <div className="bg-muted/60 h-4 w-32 animate-pulse rounded-sm" />
                        <div className="bg-muted/50 h-3 w-16 animate-pulse rounded-sm" />
                      </div>
                      <div className="bg-muted/60 h-4 w-full animate-pulse rounded-sm" />
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3">
                <div className="bg-muted/60 h-3 w-28 animate-pulse rounded-sm" />
                <div className="space-y-3">
                  {Array.from({ length: 4 }).map((_, index) => (
                    <div
                      key={`variance-${index}`}
                      className="grid grid-cols-[minmax(0,1fr)_80px] gap-3"
                    >
                      <div className="space-y-2">
                        <div className="bg-muted/60 h-4 w-40 animate-pulse rounded-sm" />
                        <div className="bg-muted/50 h-3 w-20 animate-pulse rounded-sm" />
                      </div>
                      <div className="bg-muted/60 h-4 w-full animate-pulse rounded-sm" />
                    </div>
                  ))}
                </div>
              </div>
            </DashboardCardSkeleton>
          ) : (
            <Card className="shadow-none">
              <CardHeader>
                <CardTitle>What changed</CardTitle>
              </CardHeader>
              <CardContent className="space-y-5">
                <section className="space-y-3">
                  <Eyebrow as="div">
                    <TooltipText content="Percent of selected-range citations from each domain.">
                      Top domains
                    </TooltipText>
                  </Eyebrow>
                  {sources.length === 0 ? (
                    <InlineEmpty text="No source data yet." />
                  ) : (
                    <div className="space-y-1">
                      {sources.slice(0, 4).map((source) => (
                        <div
                          key={source.domain}
                          className="flex items-start justify-between gap-3 py-1.5"
                        >
                          <div className="min-w-0 space-y-1">
                            <p className="truncate font-medium">
                              {source.domain}
                            </p>
                            <p className="text-muted-foreground text-xs">
                              {source.type}
                            </p>
                          </div>
                          <p className="shrink-0 text-sm font-medium tabular-nums">
                            {formatPercent(source.usedShare)}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </section>

                <section className="space-y-3">
                  <Eyebrow as="div">
                    <TooltipText content="Response drift across successful runs for each prompt.">
                      Prompt variance
                    </TooltipText>
                  </Eyebrow>
                  {(overview?.promptComparison?.length ?? 0) === 0 ? (
                    <InlineEmpty text="No prompt comparison data yet." />
                  ) : (
                    <div className="space-y-1">
                      {overview?.promptComparison.slice(0, 4).map((row) => {
                        const openPrompt = onOpenPrompt
                          ? () => onOpenPrompt(row.promptId)
                          : undefined;

                        return (
                          <div
                            key={row.promptId}
                            className={cn(
                              "-mx-2 rounded-md px-2 py-2",
                              openPrompt && clickableTableRowClassName
                            )}
                            role={openPrompt ? "button" : undefined}
                            tabIndex={openPrompt ? 0 : undefined}
                            aria-label={
                              openPrompt
                                ? `Open prompt detail for ${row.excerpt}`
                                : undefined
                            }
                            onClick={openPrompt}
                            onKeyDown={
                              openPrompt
                                ? (event) =>
                                    handleActivationKey(event, openPrompt)
                                : undefined
                            }
                          >
                            <div className="flex items-start justify-between gap-3">
                              <div className="min-w-0 space-y-1">
                                <p className="line-clamp-2 font-medium">
                                  {row.excerpt}
                                </p>
                                <p className="text-muted-foreground text-xs">
                                  {row.providerName} | {row.responseCount}{" "}
                                  responses
                                </p>
                              </div>
                              <div className="shrink-0 text-right">
                                <p className="text-sm font-medium tabular-nums">
                                  {formatPercent(row.responseDrift)}
                                </p>
                              </div>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </section>
              </CardContent>
            </Card>
          )}
        </div>

        {loading ? (
          <DashboardTableCardSkeleton
            titleWidth="w-24"
            showControls={false}
            rows={4}
            columns={5}
          />
        ) : (
          <Card className="shadow-none">
            <CardHeader className="flex flex-wrap items-center justify-between gap-2">
              <CardTitle>Recent runs</CardTitle>
              {onOpenRuns ? (
                <div className="flex flex-wrap gap-2">
                  {recentIssues > 0 ? (
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => onOpenRuns(["failed", "blocked"])}
                    >
                      Review failed or blocked
                    </Button>
                  ) : null}
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => onOpenRuns()}
                  >
                    {activeRunCount
                      ? `Track runs (${activeRunCount} active)`
                      : "View runs"}
                    <ArrowRight data-icon="inline-end" />
                  </Button>
                </div>
              ) : null}
            </CardHeader>
            <CardContent>
              {recentRuns.length === 0 ? (
                <InlineEmpty text="No runs captured yet." />
              ) : (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Started</TableHead>
                      <TableHead>Prompt</TableHead>
                      <TableHead>Status</TableHead>
                      <TableHead className="text-right">Runtime</TableHead>
                      <TableHead className="text-right">Sources</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {recentRuns.slice(0, 4).map((run) => {
                      const openRun = onOpenRun
                        ? () => onOpenRun(run.id)
                        : undefined;

                      return (
                        <TableRow
                          key={run.id}
                          className={cn(openRun && clickableTableRowClassName)}
                          role={openRun ? "button" : undefined}
                          tabIndex={openRun ? 0 : undefined}
                          aria-label={
                            openRun
                              ? `Open run for ${run.promptExcerpt}, started ${formatFreshness(
                                  run.startedAt
                                )}, ${formatTimestamp(run.startedAt)}`
                              : undefined
                          }
                          onClick={openRun}
                          onKeyDown={
                            openRun
                              ? (event) => handleActivationKey(event, openRun)
                              : undefined
                          }
                        >
                          <TableCell>
                            <div className="space-y-1">
                              <TimestampTooltip timestamp={run.startedAt} />
                              <p className="text-muted-foreground text-xs">
                                {run.providerName}
                              </p>
                            </div>
                          </TableCell>
                          <TableCell className="font-medium">
                            {run.promptExcerpt}
                          </TableCell>
                          <TableCell>
                            <span className={statusClassName(run.status)}>
                              {titleCase(run.status)}
                            </span>
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {formatRuntime(run)}
                          </TableCell>
                          <TableCell className="text-right tabular-nums">
                            {run.sourceCount ?? run.citationCount}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}

function TimestampTooltip({ timestamp }: { timestamp: number }) {
  const freshness = formatFreshness(timestamp);
  const exactTimestamp = formatTimestamp(timestamp);

  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span
          className="inline-flex font-medium decoration-dotted underline-offset-4 hover:underline"
          aria-label={`${freshness}, ${exactTimestamp}`}
        >
          {freshness}
        </span>
      </TooltipTrigger>
      <TooltipContent>{exactTimestamp}</TooltipContent>
    </Tooltip>
  );
}

function handleActivationKey(event: React.KeyboardEvent, action: () => void) {
  if (event.key === "Enter" || event.key === " ") {
    event.preventDefault();
    action();
  }
}

function getRuntimeMs(
  run: Pick<OverviewRun, "latencyMs" | "startedAt" | "finishedAt">
) {
  if (typeof run.latencyMs === "number") {
    return run.latencyMs;
  }
  if (typeof run.finishedAt === "number") {
    return Math.max(0, run.finishedAt - run.startedAt);
  }
  return undefined;
}

function formatRuntime(
  run: Pick<OverviewRun, "latencyMs" | "startedAt" | "finishedAt">
) {
  const value = getRuntimeMs(run);
  if (value === undefined) return "-";
  if (value < 1000) return `${Math.round(value)}ms`;
  const seconds = value / 1000;
  if (seconds < 60) return `${seconds.toFixed(seconds < 10 ? 1 : 0)}s`;
  const minutes = Math.floor(seconds / 60);
  const remainder = Math.round(seconds % 60);
  return `${minutes}m ${remainder}s`;
}

const RUN_STATUS_TO_TONE: Record<string, StatusTone> = {
  success: "success",
  failed: "danger",
  blocked: "warning",
  running: "info",
  queued: "warning",
};

function statusClassName(status: string) {
  const tone = RUN_STATUS_TO_TONE[status];
  if (!tone) return "text-sm font-medium";
  return cn("text-sm font-medium", statusTone(tone, "text"));
}

function titleCase(value: string) {
  return value
    .split("_")
    .map((item) => item.charAt(0).toUpperCase() + item.slice(1).toLowerCase())
    .join(" ");
}

function formatFreshness(timestamp: number) {
  const minutes = Math.max(1, Math.round((Date.now() - timestamp) / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function formatTimestamp(timestamp: number) {
  return new Date(timestamp).toLocaleString("en-US", {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}
