import { useEffect, useMemo, useState, type ReactNode } from "react";
import { ArrowUpRightIcon, ExternalLinkIcon, Pencil } from "lucide-react";
import { toast } from "sonner";
import type { Id } from "../../../convex/_generated/dataModel";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Card,
  CardAction,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import type {
  PromptFunnelStage,
  PromptGeneratedBy,
  PromptIntentCategory,
  PromptPriority,
  PromptSentimentLens,
} from "@/lib/prompt-categorisation";
import { cn } from "@/lib/utils";
import { InlineEmpty } from "./components/EmptyState";
import { clickableTableRowClassName } from "./components/InfoTooltip";
import type { EntityMentionRow, EntityRow } from "./EntitiesPage";

export type EntityPromptRow = {
  id: Id<"prompts">;
  excerpt: string;
  runCount: number;
  responseCount?: number;
  sourceDiversity: number;
  topEntities: string[];
  topSources?: string[];
  active: boolean;
  promptGroupName?: string;
  intentCategory: PromptIntentCategory;
  sentimentLens: PromptSentimentLens;
  funnelStage?: PromptFunnelStage;
  audience?: string;
  topic?: string;
  priority?: PromptPriority;
  generatedBy: PromptGeneratedBy;
  latestRunAt?: number;
  latestRunId?: Id<"promptRuns">;
  latestExecutionStatus?: string;
  latestResponseSummary?: string;
  latestVisibility?: number;
  latestCitationQuality?: number;
  latestSourceCount?: number;
  responseDrift?: number;
  sourceVariance?: number;
};

type EntityDetailPageProps = {
  loading?: boolean;
  entity: EntityRow | undefined;
  mentions: EntityMentionRow[];
  prompts?: EntityPromptRow[];
  promptsLoading?: boolean;
  selectedPromptId?: Id<"prompts"> | null;
  onOpenRun?: (runId: Id<"promptRuns">) => void;
  onOpenPrompt?: (promptId: Id<"prompts">) => void;
  onOpenPrompts?: (entity: EntityRow) => void;
  onUpdateEntity?: (args: {
    id: Id<"trackedEntities">;
    name?: string;
    kind?: EntityRow["kind"];
    aliases?: string[];
    ownedDomains?: string[];
    active?: boolean;
  }) => Promise<Id<"trackedEntities">>;
};

const entityKindOptions: Array<{ value: EntityRow["kind"]; label: string }> = [
  { value: "brand", label: "Brand" },
  { value: "competitor", label: "Competitor" },
  { value: "product", label: "Product" },
  { value: "feature", label: "Feature" },
  { value: "other", label: "Other" },
];

type EntityPromptStats = {
  activePromptCount: number;
  groupCount: number;
  intentCount: number;
  lensCount: number;
  recentRunCount: number;
  responseCount: number;
  averageVisibility?: number;
  averageCitationQuality?: number;
  sourceDomainCount: number;
  sourceDiversity: number;
  noRecentRunCount: number;
  latestRunAt?: number;
};

type PromptOpportunity = {
  prompt: EntityPromptRow;
  label: string;
  detail: string;
  rank: number;
};

function titleCase(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((item) => item.charAt(0).toUpperCase() + item.slice(1).toLowerCase())
    .join(" ");
}

function formatScore(value: number | undefined): string {
  if (typeof value !== "number") return "-";
  return String(Math.round(value));
}

function formatPercent(value: number | undefined): string {
  if (typeof value !== "number") return "-";
  return `${Math.round(value)}%`;
}

function formatFreshness(timestamp: number | undefined): string {
  if (!timestamp) return "-";
  const minutes = Math.max(1, Math.round((Date.now() - timestamp) / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function domainHref(domain: string): string {
  return domain.startsWith("http") ? domain : `https://${domain}`;
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function average(values: Array<number | undefined>): number | undefined {
  const numericValues = values.filter(
    (value): value is number => typeof value === "number"
  );
  if (!numericValues.length) return undefined;
  return (
    numericValues.reduce((sum, value) => sum + value, 0) / numericValues.length
  );
}

function maxTimestamp(values: Array<number | undefined>): number | undefined {
  const numericValues = values.filter(
    (value): value is number => typeof value === "number"
  );
  if (!numericValues.length) return undefined;
  return Math.max(...numericValues);
}

function buildEntityPromptStats(prompts: EntityPromptRow[]): EntityPromptStats {
  const activePrompts = prompts.filter((prompt) => prompt.active);
  const groups = new Set(
    prompts.map((prompt) => prompt.promptGroupName).filter(Boolean)
  );
  const sourceDomains = new Set(
    prompts.flatMap((prompt) => prompt.topSources ?? [])
  );

  return {
    activePromptCount: activePrompts.length,
    groupCount: groups.size,
    intentCount: new Set(prompts.map((prompt) => prompt.intentCategory)).size,
    lensCount: new Set(prompts.map((prompt) => prompt.sentimentLens)).size,
    recentRunCount: prompts.reduce((sum, prompt) => sum + prompt.runCount, 0),
    responseCount: prompts.reduce(
      (sum, prompt) => sum + (prompt.responseCount ?? 0),
      0
    ),
    averageVisibility: average(
      prompts.map((prompt) => prompt.latestVisibility)
    ),
    averageCitationQuality: average(
      prompts.map((prompt) => prompt.latestCitationQuality)
    ),
    sourceDomainCount: sourceDomains.size,
    sourceDiversity: prompts.reduce(
      (sum, prompt) => sum + prompt.sourceDiversity,
      0
    ),
    noRecentRunCount: activePrompts.filter((prompt) => prompt.runCount === 0)
      .length,
    latestRunAt: maxTimestamp(prompts.map((prompt) => prompt.latestRunAt)),
  };
}

function scoreTone(value: number | undefined): string {
  if (typeof value !== "number") return "text-muted-foreground";
  if (value >= 75) return "text-emerald-600 dark:text-emerald-300";
  if (value < 50) return "text-destructive";
  return "text-amber-600 dark:text-amber-300";
}

function promptPriorityRank(priority: PromptPriority | undefined): number {
  if (priority === "high") return 12;
  if (priority === "medium") return 6;
  return 0;
}

function promptOpportunityFor(
  prompt: EntityPromptRow
): PromptOpportunity | undefined {
  const priorityRank = promptPriorityRank(prompt.priority);

  if (prompt.active && prompt.runCount === 0) {
    return {
      prompt,
      label: "No recent run",
      detail: "Fresh coverage is missing for this prompt.",
      rank: 100 + priorityRank,
    };
  }

  if (
    typeof prompt.latestVisibility === "number" &&
    prompt.latestVisibility < 50
  ) {
    return {
      prompt,
      label: "Low answer depth",
      detail: `${formatScore(prompt.latestVisibility)} based on answer length, citations and distinct sources.`,
      rank: 90 + priorityRank,
    };
  }

  if (
    typeof prompt.latestCitationQuality === "number" &&
    prompt.latestCitationQuality < 50
  ) {
    return {
      prompt,
      label: "Weak citation quality",
      detail: `${formatScore(prompt.latestCitationQuality)} citation score.`,
      rank: 80 + priorityRank,
    };
  }

  if ((prompt.responseCount ?? 0) > 0 && prompt.sourceDiversity === 0) {
    return {
      prompt,
      label: "No source diversity",
      detail: "Responses are not producing distinct cited domains.",
      rank: 70 + priorityRank,
    };
  }

  if (typeof prompt.responseDrift === "number" && prompt.responseDrift >= 50) {
    return {
      prompt,
      label: "Answer drift",
      detail: `${formatScore(prompt.responseDrift)} drift across recent answers.`,
      rank: 60 + priorityRank,
    };
  }

  if (
    typeof prompt.sourceVariance === "number" &&
    prompt.sourceVariance >= 50
  ) {
    return {
      prompt,
      label: "Source variance",
      detail: `${formatScore(prompt.sourceVariance)} variance in cited domains.`,
      rank: 50 + priorityRank,
    };
  }

  return undefined;
}

function parseList(value: string): string[] {
  return value
    .split(/[,\n]/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Action failed.";
}

function EditEntityDialog({
  entity,
  open,
  onOpenChange,
  onUpdateEntity,
}: {
  entity: EntityRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onUpdateEntity: NonNullable<EntityDetailPageProps["onUpdateEntity"]>;
}) {
  const [name, setName] = useState(entity.name);
  const [kind, setKind] = useState<EntityRow["kind"]>(entity.kind);
  const [aliases, setAliases] = useState(entity.aliases.join(", "));
  const [ownedDomains, setOwnedDomains] = useState(
    entity.ownedDomains.join(", ")
  );
  const [active, setActive] = useState(entity.active);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(entity.name);
    setKind(entity.kind);
    setAliases(entity.aliases.join(", "));
    setOwnedDomains(entity.ownedDomains.join(", "));
    setActive(entity.active);
  }, [entity, open]);

  const save = async () => {
    const nextName = name.trim();
    if (!nextName) {
      toast.error("Entity name is required.");
      return;
    }

    setSaving(true);
    try {
      await onUpdateEntity({
        id: entity._id,
        name: nextName,
        kind,
        aliases: parseList(aliases),
        ownedDomains: parseList(ownedDomains),
        active,
      });
      toast.success("Entity updated.");
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Edit entity</DialogTitle>
          <DialogDescription className="sr-only">
            Update tracked entity metadata.
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="entity-edit-name">Name</Label>
            <Input
              id="entity-edit-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="entity-edit-kind">Kind</Label>
            <Select
              value={kind}
              onValueChange={(value) => setKind(value as EntityRow["kind"])}
            >
              <SelectTrigger id="entity-edit-kind" className="w-full">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectGroup>
                  {entityKindOptions.map((option) => (
                    <SelectItem key={option.value} value={option.value}>
                      {option.label}
                    </SelectItem>
                  ))}
                </SelectGroup>
              </SelectContent>
            </Select>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="entity-edit-domains">Owned domains</Label>
            <Textarea
              id="entity-edit-domains"
              value={ownedDomains}
              onChange={(event) => setOwnedDomains(event.target.value)}
              rows={3}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="entity-edit-aliases">Aliases</Label>
            <Textarea
              id="entity-edit-aliases"
              value={aliases}
              onChange={(event) => setAliases(event.target.value)}
              rows={3}
            />
          </div>
          <div className="flex items-center justify-between gap-4 rounded-lg border px-3 py-2">
            <Label htmlFor="entity-edit-active">Active</Label>
            <Switch
              id="entity-edit-active"
              checked={active}
              onCheckedChange={setActive}
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
          >
            Cancel
          </Button>
          <Button type="button" onClick={() => void save()} disabled={saving}>
            {saving ? "Saving..." : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EntityDetailPage({
  loading = false,
  entity,
  mentions,
  prompts = [],
  promptsLoading = false,
  selectedPromptId = null,
  onOpenRun,
  onOpenPrompt,
  onOpenPrompts,
  onUpdateEntity,
}: EntityDetailPageProps) {
  const [editOpen, setEditOpen] = useState(false);
  const promptStats = useMemo(() => buildEntityPromptStats(prompts), [prompts]);
  const promptOpportunities = useMemo(
    () =>
      prompts
        .map(promptOpportunityFor)
        .filter(
          (opportunity): opportunity is PromptOpportunity =>
            opportunity !== undefined
        )
        .sort(
          (left, right) =>
            right.rank - left.rank ||
            left.prompt.excerpt.localeCompare(right.prompt.excerpt)
        )
        .slice(0, 4),
    [prompts]
  );

  if (loading) {
    return (
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          <Card>
            <CardContent>
              <div className="bg-muted/40 h-48 rounded-md" />
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  if (!entity) {
    return (
      <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
        <div className="px-4 lg:px-6">
          <InlineEmpty text="Entity not found." />
        </div>
      </div>
    );
  }

  const primaryDomain = entity.ownedDomains[0];
  const aliasesAndDomains = [
    ...new Set([...entity.aliases, ...entity.ownedDomains]),
  ].join(", ");
  const promptCoverage = `${entity.promptGroupCount} groups / ${entity.promptCount} prompts`;
  const mentionCoverage = `${entity.mentionCount} / ${entity.citationCount}`;

  return (
    <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
      {onUpdateEntity ? (
        <EditEntityDialog
          entity={entity}
          open={editOpen}
          onOpenChange={setEditOpen}
          onUpdateEntity={onUpdateEntity}
        />
      ) : null}
      <div className="flex flex-col gap-4 px-4 lg:px-6">
        <Card size="sm">
          <CardContent className="space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="text-muted-foreground flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                <span>{titleCase(entity.kind)}</span>
                <span aria-hidden="true">/</span>
                <span className="font-mono text-xs">{entity.slug}</span>
                {primaryDomain ? (
                  <>
                    <span aria-hidden="true">/</span>
                    <a
                      href={domainHref(primaryDomain)}
                      target="_blank"
                      rel="noreferrer"
                      className="focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span className="min-w-0 break-words">
                        {primaryDomain}
                      </span>
                      <ExternalLinkIcon
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </a>
                  </>
                ) : null}
                <span aria-hidden="true">/</span>
                <span>{entity.active ? "Active" : "Paused"}</span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
                {onUpdateEntity ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    aria-label={`Edit ${entity.name}`}
                    onClick={() => setEditOpen(true)}
                  >
                    <Pencil data-icon="inline-start" />
                    Edit
                  </Button>
                ) : null}
                {onOpenPrompts ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8"
                    onClick={() => onOpenPrompts(entity)}
                  >
                    <ArrowUpRightIcon data-icon="inline-start" />
                    View prompts
                  </Button>
                ) : null}
              </div>
            </div>

            <div className="grid gap-x-6 gap-y-2 border-t pt-2.5 sm:grid-cols-2 lg:grid-cols-4">
              <Fact label="Prompts" value={promptCoverage} />
              <Fact label="Runs" value={String(entity.runCount)} />
              <Fact label="Responses" value={String(entity.responseCount)} />
              <Fact label="Mentions / citations" value={mentionCoverage} />
              <Fact
                label="Responses mentioning this entity"
                value={String(entity.mentionedResponseCount)}
              />
              <Fact
                label="Owned citations"
                value={String(entity.ownedCitationCount)}
              />
              <Fact label="Aliases">{aliasesAndDomains || "-"}</Fact>
            </div>
          </CardContent>
        </Card>

        <EntityPromptsCard
          loading={promptsLoading}
          prompts={prompts}
          stats={promptStats}
          opportunities={promptOpportunities}
          selectedPromptId={selectedPromptId}
          onOpenPrompt={onOpenPrompt}
          onOpenLibrary={
            onOpenPrompts ? () => onOpenPrompts(entity) : undefined
          }
        />

        <Card size="sm">
          <CardHeader className="border-b">
            <CardTitle>Recent mentions</CardTitle>
          </CardHeader>
          <CardContent>
            {mentions.length ? (
              <Table className="min-w-[640px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Prompt</TableHead>
                    <TableHead className="w-[160px]">Provider</TableHead>
                    <TableHead className="w-[140px] text-right">
                      Mention / citation
                    </TableHead>
                    <TableHead className="w-[200px]">Signal</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {mentions.map((mention) => (
                    <TableRow
                      key={`${String(mention.promptRunId)}-${mention.slug}`}
                      className={
                        onOpenRun ? clickableTableRowClassName : undefined
                      }
                      tabIndex={onOpenRun ? 0 : undefined}
                      onClick={
                        onOpenRun
                          ? () => onOpenRun(mention.promptRunId)
                          : undefined
                      }
                      onKeyDown={
                        onOpenRun
                          ? (event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                event.preventDefault();
                                onOpenRun(mention.promptRunId);
                              }
                            }
                          : undefined
                      }
                    >
                      <TableCell className="max-w-[420px] whitespace-normal">
                        <div className="line-clamp-2 font-medium">
                          {mention.promptExcerpt}
                        </div>
                        {mention.evidence ? (
                          <div className="text-muted-foreground mt-1 line-clamp-1 text-xs">
                            {mention.evidence}
                          </div>
                        ) : null}
                      </TableCell>
                      <TableCell>
                        <div>{mention.providerName}</div>
                        <div className="text-muted-foreground text-xs">
                          {formatFreshness(mention.startedAt)}
                        </div>
                      </TableCell>
                      <TableCell className="text-right tabular-nums">
                        {mention.mentionCount} / {mention.citationCount}
                      </TableCell>
                      <TableCell>
                        <div className="flex items-center gap-1.5">
                          <div className="flex flex-wrap gap-1.5">
                            {mention.sentiment ? (
                              <Badge variant="outline">
                                {titleCase(mention.sentiment)}
                              </Badge>
                            ) : null}
                            {mention.confidence !== undefined ? (
                              <Badge variant="outline">
                                {formatPercent(mention.confidence * 100)}
                              </Badge>
                            ) : null}
                          </div>
                          {onOpenRun ? (
                            <ArrowUpRightIcon
                              className="text-muted-foreground ml-auto size-4 shrink-0"
                              aria-hidden="true"
                            />
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            ) : (
              <InlineEmpty text="No entity mentions captured yet." />
            )}
          </CardContent>
        </Card>
      </div>
    </div>
  );
}

function EntityPromptsCard({
  loading,
  prompts,
  stats,
  opportunities,
  selectedPromptId,
  onOpenPrompt,
  onOpenLibrary,
}: {
  loading: boolean;
  prompts: EntityPromptRow[];
  stats: EntityPromptStats;
  opportunities: PromptOpportunity[];
  selectedPromptId: Id<"prompts"> | null;
  onOpenPrompt?: (promptId: Id<"prompts">) => void;
  onOpenLibrary?: () => void;
}) {
  return (
    <Card size="sm">
      <CardHeader className="border-b">
        <CardTitle>Prompts</CardTitle>
        {onOpenLibrary ? (
          <CardAction>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8"
              onClick={onOpenLibrary}
            >
              View all
            </Button>
          </CardAction>
        ) : null}
      </CardHeader>
      <CardContent className="space-y-3">
        {loading ? (
          <PromptIntelligenceSkeleton />
        ) : prompts.length ? (
          <>
            <div className="grid gap-x-6 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
              <Fact
                label="Active"
                value={`${stats.activePromptCount} / ${prompts.length}`}
              />
              <Fact
                label="Territories"
                value={`${pluralize(stats.groupCount, "group")} / ${pluralize(
                  stats.intentCount,
                  "intent"
                )}`}
              />
              <Fact
                label="Lens mix"
                value={pluralize(stats.lensCount, "lens", "lenses")}
              />
              <Fact label="Recent runs" value={String(stats.recentRunCount)} />
              <Fact label="Responses" value={String(stats.responseCount)} />
              <Fact label="Needs runs" value={String(stats.noRecentRunCount)} />
              <Fact
                label="Avg answer depth"
                value={formatScore(stats.averageVisibility)}
              />
              <Fact
                label="Avg citation quality"
                value={formatScore(stats.averageCitationQuality)}
              />
              <Fact
                label="Source diversity"
                value={`${stats.sourceDiversity} across ${pluralize(
                  stats.sourceDomainCount,
                  "domain"
                )}`}
              />
              <Fact
                label="Latest run"
                value={
                  stats.latestRunAt ? formatFreshness(stats.latestRunAt) : "-"
                }
              />
            </div>

            {opportunities.length ? (
              <div className="border-t pt-3">
                <div className="text-muted-foreground mb-1 text-xs font-medium uppercase">
                  Attention
                </div>
                <div className="divide-border divide-y">
                  {opportunities.map((opportunity) => (
                    <button
                      key={`${String(opportunity.prompt.id)}-${opportunity.label}`}
                      type="button"
                      className="hover:bg-muted/40 focus-visible:ring-ring flex w-full items-center justify-between gap-4 rounded-sm py-2 text-left focus-visible:ring-2 focus-visible:outline-none"
                      onClick={() => onOpenPrompt?.(opportunity.prompt.id)}
                    >
                      <span className="min-w-0">
                        <span className="block truncate font-medium">
                          {opportunity.label}
                        </span>
                        <span className="text-muted-foreground line-clamp-1 text-xs">
                          {opportunity.prompt.excerpt}
                        </span>
                      </span>
                      <span className="text-muted-foreground hidden shrink-0 text-xs md:block">
                        {opportunity.detail}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <div className="overflow-x-auto border-t">
              <Table className="min-w-[1040px]">
                <TableHeader>
                  <TableRow>
                    <TableHead>Prompt</TableHead>
                    <TableHead className="w-[220px]">Territory</TableHead>
                    <TableHead className="w-[170px]">Signals</TableHead>
                    <TableHead className="w-[190px]">Quality</TableHead>
                    <TableHead className="w-[130px]">State</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {prompts.map((prompt) => {
                    const isSelected = selectedPromptId === prompt.id;
                    return (
                      <TableRow
                        key={String(prompt.id)}
                        tabIndex={onOpenPrompt ? 0 : undefined}
                        aria-label={`Open prompt details for ${prompt.excerpt}`}
                        aria-selected={isSelected}
                        className={cn(
                          onOpenPrompt && clickableTableRowClassName,
                          isSelected && "bg-muted/30"
                        )}
                        onClick={
                          onOpenPrompt
                            ? () => onOpenPrompt(prompt.id)
                            : undefined
                        }
                        onKeyDown={
                          onOpenPrompt
                            ? (event) => {
                                if (
                                  event.key === "Enter" ||
                                  event.key === " "
                                ) {
                                  event.preventDefault();
                                  onOpenPrompt(prompt.id);
                                }
                              }
                            : undefined
                        }
                      >
                        <TableCell className="max-w-[420px] whitespace-normal">
                          <div className="line-clamp-2 font-medium break-words">
                            {prompt.excerpt}
                          </div>
                          {prompt.latestResponseSummary ? (
                            <div className="text-muted-foreground mt-1 line-clamp-1 text-xs">
                              {prompt.latestResponseSummary}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div className="line-clamp-1 font-medium">
                            {prompt.promptGroupName ?? "Ungrouped"}
                          </div>
                          <div className="text-muted-foreground mt-1 line-clamp-1 text-xs">
                            {titleCase(prompt.intentCategory)} /{" "}
                            {titleCase(prompt.sentimentLens)}
                          </div>
                          <div className="text-muted-foreground mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs">
                            {prompt.audience ? (
                              <span>{prompt.audience}</span>
                            ) : null}
                            {prompt.topic ? <span>{prompt.topic}</span> : null}
                            {prompt.priority ? (
                              <span>{titleCase(prompt.priority)}</span>
                            ) : null}
                          </div>
                        </TableCell>
                        <TableCell>
                          <div className="grid grid-cols-3 gap-2 text-xs">
                            <MiniMetric
                              label="Runs"
                              value={String(prompt.runCount)}
                            />
                            <MiniMetric
                              label="Sources"
                              value={String(prompt.sourceDiversity)}
                            />
                            <MiniMetric
                              label="Entities"
                              value={String(prompt.topEntities.length)}
                            />
                          </div>
                          {prompt.topSources?.length ? (
                            <div className="text-muted-foreground mt-2 line-clamp-1 text-xs">
                              {prompt.topSources.join(", ")}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          <div className="grid grid-cols-2 gap-2 text-xs">
                            <MiniMetric
                              label="Depth"
                              value={formatScore(prompt.latestVisibility)}
                              valueClassName={scoreTone(
                                prompt.latestVisibility
                              )}
                            />
                            <MiniMetric
                              label="Cite"
                              value={formatScore(prompt.latestCitationQuality)}
                              valueClassName={scoreTone(
                                prompt.latestCitationQuality
                              )}
                            />
                          </div>
                          <div className="text-muted-foreground mt-2 line-clamp-1 text-xs">
                            Drift {formatScore(prompt.responseDrift)} / Sources{" "}
                            {formatScore(prompt.sourceVariance)}
                          </div>
                        </TableCell>
                        <TableCell>
                          <Badge
                            variant={prompt.active ? "outline" : "secondary"}
                          >
                            {prompt.active ? "Active" : "Paused"}
                          </Badge>
                          <div className="text-muted-foreground mt-2 text-xs">
                            {prompt.latestRunAt
                              ? formatFreshness(prompt.latestRunAt)
                              : "No recent run"}
                          </div>
                        </TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
          </>
        ) : (
          <InlineEmpty text="No prompts are attached to this entity yet." />
        )}
      </CardContent>
    </Card>
  );
}

function PromptIntelligenceSkeleton() {
  return (
    <div className="space-y-3">
      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
        {Array.from({ length: 8 }).map((_, index) => (
          <div key={index} className="space-y-2">
            <div className="bg-muted/50 h-3 w-20 rounded" />
            <div className="bg-muted/40 h-4 w-28 rounded" />
          </div>
        ))}
      </div>
      <div className="bg-muted/40 h-40 rounded-md" />
    </div>
  );
}

function MiniMetric({
  label,
  value,
  valueClassName,
}: {
  label: string;
  value: string;
  valueClassName?: string;
}) {
  return (
    <div className="min-w-0">
      <div className="text-muted-foreground">{label}</div>
      <div className={cn("font-medium tabular-nums", valueClassName)}>
        {value}
      </div>
    </div>
  );
}

function Fact({
  label,
  value,
  children,
}: {
  label: string;
  value?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-wrap gap-x-2 text-sm leading-6">
      <span className="text-muted-foreground">{label}</span>
      <span className="min-w-0 truncate font-medium tabular-nums">
        {children ?? value}
      </span>
    </div>
  );
}
