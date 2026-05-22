import { useMemo, useState } from "react";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  ArrowUpRight,
  Bot,
  MoreHorizontal,
  Play,
  RefreshCw,
} from "lucide-react";
import { toast } from "sonner";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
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
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { TooltipText } from "@/components/ui/tooltip-text";
import { cn } from "@/lib/utils";
import { Eyebrow } from "@/components/ui/eyebrow";
import { InlineEmpty } from "./components/EmptyState";
import { clickableTableRowClassName } from "./components/InfoTooltip";
import { DashboardTableCardSkeleton } from "./components/LoadingState";
import { DeleteConfirmationDialog } from "./components/DeleteConfirmationDialog";

type TrackedKind = "brand" | "competitor" | "product" | "feature" | "other";
type GenerationStatus = "queued" | "running" | "success" | "failed";
type BrowserEngine = "camoufox" | "nodriver" | "playwright";

export type EntityRow = {
  _id: Id<"trackedEntities">;
  name: string;
  slug: string;
  kind: TrackedKind;
  aliases: string[];
  ownedDomains: string[];
  active: boolean;
  promptCount: number;
  promptGroupCount: number;
  runCount: number;
  responseCount: number;
  mentionedResponseCount: number;
  mentionCount: number;
  citationCount: number;
  ownedCitationCount: number;
  latestRunAt?: number;
  averageVisibility?: number;
  averageCitationQuality?: number;
  latestGeneration?: {
    id: Id<"entityPromptGenerationRuns">;
    status: GenerationStatus;
    queuedAt: number;
    startedAt?: number;
    finishedAt?: number;
    model?: string;
    error?: string;
    generatedPromptCount?: number;
    generatedGroupCount?: number;
  };
};

export type EntityMentionRow = {
  promptRunId: Id<"promptRuns">;
  entityId?: Id<"trackedEntities">;
  name: string;
  slug: string;
  kind: TrackedKind;
  mentionCount: number;
  citationCount: number;
  ownedCitationCount: number;
  sentiment?: "positive" | "neutral" | "negative" | "mixed";
  detectionSource?: "deterministic" | "codex";
  confidence?: number;
  evidence?: string;
  matchedTerms: string[];
  promptId: Id<"prompts">;
  promptExcerpt: string;
  providerName: string;
  startedAt: number;
};

type EntityVisibilityData = {
  entities: EntityRow[];
  recentMentions: EntityMentionRow[];
  meta: {
    entityCount: number;
    activeEntityCount: number;
    competitorCount: number;
    promptCount: number;
    mentionCount: number;
    citationCount: number;
  };
};

type CreateEntityArgs = {
  name: string;
  kind: TrackedKind;
  aliases?: string[];
  ownedDomains?: string[];
  websiteUrl?: string;
  researchSummary?: string;
};

type EntitiesPageProps = {
  loading?: boolean;
  data?: EntityVisibilityData;
  searchValue: string;
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  onCreateEntity: (args: CreateEntityArgs) => Promise<{
    entityId: Id<"trackedEntities">;
    generationId: Id<"entityPromptGenerationRuns">;
  }>;
  onUpdateEntity: (args: {
    id: Id<"trackedEntities">;
    name?: string;
    kind?: TrackedKind;
    aliases?: string[];
    ownedDomains?: string[];
    active?: boolean;
  }) => Promise<Id<"trackedEntities">>;
  onDeleteEntity: (args: {
    id: Id<"trackedEntities">;
  }) => Promise<Id<"trackedEntities">>;
  onQueueEntityPromptGeneration: (args: {
    entityId: Id<"trackedEntities">;
    websiteUrl?: string;
    researchSummary?: string;
  }) => Promise<Id<"entityPromptGenerationRuns">>;
  onTriggerEntityPromptsNow: (args: {
    entityId: Id<"trackedEntities">;
    label?: string;
    browserEngine?: BrowserEngine;
  }) => Promise<{ queuedCount: number }>;
  onOpenPromptsForEntity: (entity: EntityRow) => void;
  onOpenEntity: (entity: EntityRow) => void;
  onOpenRun: (runId: Id<"promptRuns">) => void;
};

const createEntityDescription =
  "Entity creation queues Codex to draft categorised GEO/AEO prompt groups.";

function parseCommaList(value: string): string[] {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);
}

function titleCase(value: string): string {
  return value
    .split(/[-_\s]+/)
    .filter(Boolean)
    .map((item) => item.charAt(0).toUpperCase() + item.slice(1).toLowerCase())
    .join(" ");
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return "Action failed.";
}

function formatFreshness(timestamp: number | undefined): string {
  if (!timestamp) return "-";
  const minutes = Math.max(1, Math.round((Date.now() - timestamp) / 60000));
  if (minutes < 60) return `${minutes}m ago`;
  const hours = Math.round(minutes / 60);
  if (hours < 48) return `${hours}h ago`;
  return `${Math.round(hours / 24)}d ago`;
}

function formatPercent(value: number | undefined): string {
  if (typeof value !== "number") return "-";
  return `${Math.round(value)}%`;
}

function websiteUrlForEntity(entity: EntityRow): string | undefined {
  const domain = entity.ownedDomains[0];
  if (!domain) return undefined;
  return domain.startsWith("http") ? domain : `https://${domain}`;
}

function generationLabel(generation: EntityRow["latestGeneration"]) {
  if (!generation) return "Not queued";
  if (generation.status === "success") {
    const promptCount = generation.generatedPromptCount ?? 0;
    const groupCount = generation.generatedGroupCount ?? 0;
    return `${groupCount} groups, ${promptCount} prompts`;
  }
  return titleCase(generation.status);
}

function curationStatusLabel(generation: EntityRow["latestGeneration"]) {
  if (!generation) return "Not queued";
  if (generation.status === "success") return "Curated";
  return titleCase(generation.status);
}

function curationFreshnessLabel(generation: EntityRow["latestGeneration"]) {
  if (!generation) return null;
  const timestamp =
    generation.finishedAt ?? generation.startedAt ?? generation.queuedAt;
  const prefix =
    generation.status === "queued"
      ? "Queued"
      : generation.status === "running"
        ? "Started"
        : generation.status === "failed"
          ? "Failed"
          : "Updated";
  return `${prefix} ${formatFreshness(timestamp)}`;
}

function CreateEntityDialog({
  open,
  onOpenChange,
  onCreateEntity,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCreateEntity: EntitiesPageProps["onCreateEntity"];
}) {
  const [name, setName] = useState("");
  const [website, setWebsite] = useState("");
  const [aliases, setAliases] = useState("");
  const [researchSummary, setResearchSummary] = useState("");
  const [creating, setCreating] = useState(false);

  const reset = () => {
    setName("");
    setWebsite("");
    setAliases("");
    setResearchSummary("");
  };

  const createEntity = async () => {
    if (creating) return;
    const trimmedName = name.trim();
    if (!trimmedName) {
      toast.error("Entity name is required.");
      return;
    }

    const ownedDomains = parseCommaList(website);
    const websiteUrl = ownedDomains[0] ?? website.trim();
    try {
      setCreating(true);
      const result = await onCreateEntity({
        name: trimmedName,
        kind: "brand",
        aliases: parseCommaList(aliases),
        ownedDomains: ownedDomains.length ? ownedDomains : undefined,
        websiteUrl,
        researchSummary: researchSummary.trim() || undefined,
      });
      toast.success("Entity created. Codex curation queued.", {
        description: `Generation ${String(result.generationId)} is ready for the bridge worker.`,
      });
      reset();
      onOpenChange(false);
    } catch (error) {
      toast.error(errorMessage(error));
    } finally {
      setCreating(false);
    }
  };

  const handleOpenChange = (nextOpen: boolean) => {
    if (creating) return;
    if (!nextOpen) reset();
    onOpenChange(nextOpen);
  };

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-xl">
        <DialogHeader>
          <DialogTitle>
            <TooltipText content={createEntityDescription}>
              New tracked entity
            </TooltipText>
          </DialogTitle>
          <DialogDescription className="sr-only">
            {createEntityDescription}
          </DialogDescription>
        </DialogHeader>
        <div className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="entity-name">Entity name</Label>
            <Input
              id="entity-name"
              value={name}
              onChange={(event) => setName(event.target.value)}
              placeholder="e.g. OpenPeec"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="entity-website">Website / owned domains</Label>
            <Input
              id="entity-website"
              value={website}
              onChange={(event) => setWebsite(event.target.value)}
              placeholder="e.g. https://openpeec.ai"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="entity-aliases">Known aliases</Label>
            <Input
              id="entity-aliases"
              value={aliases}
              onChange={(event) => setAliases(event.target.value)}
              placeholder="e.g. Open Peec, OpenPeec AI"
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="entity-research">Research notes</Label>
            <Textarea
              id="entity-research"
              value={researchSummary}
              onChange={(event) => setResearchSummary(event.target.value)}
              rows={4}
              placeholder="Add positioning, audience, product, or competitor notes for Codex."
            />
          </div>
        </div>
        <DialogFooter>
          <Button
            type="button"
            variant="outline"
            className="h-10 sm:h-8"
            disabled={creating}
            onClick={() => handleOpenChange(false)}
          >
            Cancel
          </Button>
          <Button
            type="button"
            className="h-10 sm:h-8"
            disabled={creating}
            onClick={() => void createEntity()}
          >
            {creating ? (
              <RefreshCw data-icon="inline-start" className="animate-spin" />
            ) : (
              <Bot data-icon="inline-start" />
            )}
            {creating ? "Creating..." : "Create and curate"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

export function EntitiesPage({
  loading = false,
  data,
  searchValue,
  createOpen,
  onCreateOpenChange,
  onCreateEntity,
  onUpdateEntity,
  onDeleteEntity,
  onQueueEntityPromptGeneration,
  onTriggerEntityPromptsNow,
  onOpenPromptsForEntity,
  onOpenEntity,
  onOpenRun,
}: EntitiesPageProps) {
  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const [entityToDelete, setEntityToDelete] = useState<EntityRow | null>(null);
  const isCreateOpen = createOpen ?? internalCreateOpen;
  const setCreateOpen = onCreateOpenChange ?? setInternalCreateOpen;
  const needle = searchValue.trim().toLowerCase();
  const meta = data?.meta;
  const hasRecentMentionData = (data?.recentMentions.length ?? 0) > 0;
  const showRecentMentions = hasRecentMentionData || Boolean(needle);

  const filteredEntities = useMemo(() => {
    const entities = data?.entities ?? [];
    return entities.filter((entity) => {
      if (!needle) return true;
      return `${entity.name} ${entity.slug} ${entity.kind} ${entity.aliases.join(" ")} ${entity.ownedDomains.join(" ")} ${generationLabel(entity.latestGeneration)}`
        .toLowerCase()
        .includes(needle);
    });
  }, [data?.entities, needle]);

  const filteredMentions = useMemo(() => {
    const recentMentions = data?.recentMentions ?? [];
    return recentMentions.filter((mention) => {
      if (!needle) return true;
      return `${mention.name} ${mention.kind} ${mention.promptExcerpt} ${mention.providerName} ${mention.sentiment ?? ""} ${mention.evidence ?? ""}`
        .toLowerCase()
        .includes(needle);
    });
  }, [data?.recentMentions, needle]);

  const createGeneration = async (entity: EntityRow) => {
    try {
      const generationId = await onQueueEntityPromptGeneration({
        entityId: entity._id,
        websiteUrl: websiteUrlForEntity(entity),
      });
      toast.success("Codex curation queued.", {
        description: `Generation ${String(generationId)} is ready for the bridge worker.`,
      });
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const runEntity = async (entity: EntityRow) => {
    try {
      const result = await onTriggerEntityPromptsNow({
        entityId: entity._id,
        label: entity.name,
        browserEngine: "camoufox",
      });
      toast.success(
        result.queuedCount === 1
          ? "Entity run queued."
          : `Queued ${result.queuedCount} entity runs.`
      );
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const renameEntity = async (entity: EntityRow) => {
    const next = window.prompt("New entity name", entity.name);
    if (!next || next.trim() === entity.name) return;
    try {
      await onUpdateEntity({ id: entity._id, name: next.trim() });
      toast.success("Entity updated.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const toggleEntity = async (entity: EntityRow) => {
    try {
      await onUpdateEntity({ id: entity._id, active: !entity.active });
      toast.success(entity.active ? "Entity paused." : "Entity resumed.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const deleteEntity = async (entity: EntityRow) => {
    try {
      await onDeleteEntity({ id: entity._id });
      toast.success("Entity deleted.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
      <CreateEntityDialog
        open={isCreateOpen}
        onOpenChange={setCreateOpen}
        onCreateEntity={onCreateEntity}
      />
      <DeleteConfirmationDialog
        open={entityToDelete !== null}
        onOpenChange={(open) => {
          if (!open) setEntityToDelete(null);
        }}
        title="Delete entity?"
        description={`This will permanently delete ${
          entityToDelete?.name ?? "this entity"
        } and remove it from tracking.`}
        confirmLabel="Delete entity"
        onConfirm={() =>
          entityToDelete ? deleteEntity(entityToDelete) : undefined
        }
      />

      <div className="px-4 lg:px-6">
        {loading ? (
          <DashboardTableCardSkeleton titleWidth="w-20" rows={6} columns={5} />
        ) : (
          <Card>
            <CardHeader className="gap-3 border-b sm:flex sm:items-center sm:justify-between">
              <CardTitle>Tracked entities</CardTitle>
              <div className="flex flex-wrap items-center gap-1.5">
                <SummaryStat
                  value={String(meta?.activeEntityCount ?? 0)}
                  label="active"
                />
                <SummaryStat
                  value={String(meta?.competitorCount ?? 0)}
                  label="competitors"
                />
                <SummaryStat
                  value={String(meta?.promptCount ?? 0)}
                  label="prompts"
                />
                <SummaryStat
                  value={String(meta?.mentionCount ?? 0)}
                  label="mentions"
                />
                <SummaryStat
                  value={String(meta?.citationCount ?? 0)}
                  label="citations"
                />
              </div>
            </CardHeader>
            <CardContent>
              {filteredEntities.length === 0 ? (
                <InlineEmpty text="No tracked entities match the current search." />
              ) : (
                <>
                  <div className="space-y-4 md:hidden">
                    {filteredEntities.map((entity) => (
                      <div
                        key={String(entity._id)}
                        className="border-b pb-4 last:border-b-0 last:pb-0"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <EntityMeta
                            entity={entity}
                            onOpen={() => onOpenEntity(entity)}
                          />
                          <EntityActions
                            entity={entity}
                            onOpenPrompts={() => onOpenPromptsForEntity(entity)}
                            onGenerate={() => void createGeneration(entity)}
                            onRun={() => void runEntity(entity)}
                            onRename={() => void renameEntity(entity)}
                            onToggle={() => void toggleEntity(entity)}
                            onDelete={() => setEntityToDelete(entity)}
                          />
                        </div>
                        <div className="mt-4 grid gap-4 min-[420px]:grid-cols-2">
                          <div className="min-w-0 space-y-2">
                            <Eyebrow>Prompts</Eyebrow>
                            <EntityPromptSummary
                              entity={entity}
                              onOpen={() => onOpenPromptsForEntity(entity)}
                            />
                          </div>
                          <div className="min-w-0 space-y-2">
                            <Eyebrow>Curation</Eyebrow>
                            <EntityCurationSummary entity={entity} />
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                  <Table className="hidden md:table">
                    <TableHeader>
                      <TableRow>
                        <TableHead>Entity</TableHead>
                        <TableHead>Prompts</TableHead>
                        <TableHead className="w-[124px]">Curation</TableHead>
                        <TableHead className="w-8">
                          <span className="sr-only">Actions</span>
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {filteredEntities.map((entity) => (
                        <TableRow key={String(entity._id)}>
                          <TableCell className="min-w-[150px]">
                            <EntityMeta
                              entity={entity}
                              onOpen={() => onOpenEntity(entity)}
                            />
                          </TableCell>
                          <TableCell className="min-w-[120px]">
                            <EntityPromptSummary
                              entity={entity}
                              onOpen={() => onOpenPromptsForEntity(entity)}
                            />
                          </TableCell>
                          <TableCell className="w-[124px]">
                            <EntityCurationSummary entity={entity} />
                          </TableCell>
                          <TableCell className="w-8 text-right">
                            <EntityActions
                              entity={entity}
                              onOpenPrompts={() =>
                                onOpenPromptsForEntity(entity)
                              }
                              onGenerate={() => void createGeneration(entity)}
                              onRun={() => void runEntity(entity)}
                              onRename={() => void renameEntity(entity)}
                              onToggle={() => void toggleEntity(entity)}
                              onDelete={() => setEntityToDelete(entity)}
                            />
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </>
              )}
            </CardContent>
          </Card>
        )}
      </div>

      {showRecentMentions ? (
        <div className="px-4 lg:px-6">
          <Card>
            <CardHeader className="border-b">
              <CardTitle>Recent mentions</CardTitle>
            </CardHeader>
            <CardContent>
              {filteredMentions.length === 0 ? (
                <InlineEmpty
                  text={
                    hasRecentMentionData
                      ? "No mentions match the current search."
                      : "No entity mentions captured yet."
                  }
                />
              ) : (
                <Table className="min-w-[760px]">
                  <TableHeader>
                    <TableRow>
                      <TableHead>Entity</TableHead>
                      <TableHead>Prompt</TableHead>
                      <TableHead>Provider</TableHead>
                      <TableHead className="text-right">
                        Mention / citation
                      </TableHead>
                      <TableHead>Signal</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {filteredMentions.map((mention) => (
                      <TableRow
                        key={`${String(mention.promptRunId)}-${mention.slug}`}
                        className={clickableTableRowClassName}
                        tabIndex={0}
                        onClick={() => onOpenRun(mention.promptRunId)}
                        onKeyDown={(event) => {
                          if (event.key === "Enter" || event.key === " ") {
                            event.preventDefault();
                            onOpenRun(mention.promptRunId);
                          }
                        }}
                      >
                        <TableCell>
                          <div className="font-medium">{mention.name}</div>
                          <div className="text-muted-foreground text-xs">
                            {titleCase(mention.kind)}
                          </div>
                        </TableCell>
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
                          <div className="flex flex-wrap gap-1.5">
                            {mention.sentiment ? (
                              <Badge variant="outline">
                                {titleCase(mention.sentiment)}
                              </Badge>
                            ) : null}
                            {mention.detectionSource ? (
                              <Badge variant="secondary">
                                {titleCase(mention.detectionSource)}
                              </Badge>
                            ) : null}
                            {mention.confidence !== undefined ? (
                              <Badge variant="outline">
                                {formatPercent(mention.confidence * 100)}
                              </Badge>
                            ) : null}
                          </div>
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              )}
            </CardContent>
          </Card>
        </div>
      ) : null}
    </div>
  );
}

function SummaryStat({ label, value }: { label: string; value: string }) {
  return (
    <span className="bg-muted/50 text-muted-foreground inline-flex h-6 items-center gap-1 rounded-md border px-2 text-xs">
      <span className="text-foreground font-medium tabular-nums">{value}</span>
      <span>{label}</span>
    </span>
  );
}

function EntityMeta({
  entity,
  onOpen,
}: {
  entity: EntityRow;
  onOpen?: () => void;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-1.5">
      <div className="flex items-center gap-2">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className="focus-visible:ring-ring truncate rounded-sm text-left font-medium underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
          >
            {entity.name}
          </button>
        ) : (
          <span className="truncate font-medium">{entity.name}</span>
        )}
      </div>
    </div>
  );
}

function EntityPromptSummary({
  entity,
  onOpen,
}: {
  entity: EntityRow;
  onOpen?: () => void;
}) {
  const label = (
    <>
      <span className="font-medium">{entity.promptGroupCount}</span> groups /{" "}
      <span className="font-medium">{entity.promptCount}</span> prompts
    </>
  );

  return (
    <div className="flex flex-col gap-2">
      <div className="text-sm">
        {onOpen ? (
          <button
            type="button"
            onClick={onOpen}
            className="focus-visible:ring-ring rounded-sm text-left underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
            aria-label={`Open prompts for ${entity.name}`}
          >
            {label}
          </button>
        ) : (
          label
        )}
      </div>
    </div>
  );
}

function EntityCurationSummary({ entity }: { entity: EntityRow }) {
  const generation = entity.latestGeneration;
  const freshness = curationFreshnessLabel(generation);

  return (
    <div className="flex flex-col gap-0.5">
      <span
        className={cn(
          "text-sm font-medium",
          generation?.status === "failed" && "text-destructive",
          generation?.status === "running" && "text-info",
          generation?.status === "queued" && "text-muted-foreground"
        )}
      >
        {curationStatusLabel(generation)}
      </span>
      {freshness ? (
        <span className="text-muted-foreground text-xs">{freshness}</span>
      ) : null}
    </div>
  );
}

function EntityActions({
  entity,
  onOpenPrompts,
  onGenerate,
  onRun,
  onRename,
  onToggle,
  onDelete,
}: {
  entity: EntityRow;
  onOpenPrompts: () => void;
  onGenerate: () => void;
  onRun: () => void;
  onRename: () => void;
  onToggle: () => void;
  onDelete: () => void;
}) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="icon-sm"
          aria-label={`Actions for ${entity.name}`}
        >
          <MoreHorizontal />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-52">
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onOpenPrompts}>
            <ArrowUpRight />
            Open prompts
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onGenerate}>
            <RefreshCw />
            Curate prompts
          </DropdownMenuItem>
          <DropdownMenuItem onSelect={onRun}>
            <Play />
            Run prompts
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuItem onSelect={onRename}>Rename</DropdownMenuItem>
          <DropdownMenuItem onSelect={onToggle}>
            {entity.active ? "Pause" : "Resume"}
          </DropdownMenuItem>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="destructive" onSelect={onDelete}>
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
