import {
  Fragment,
  useEffect,
  useMemo,
  useState,
  type KeyboardEvent,
} from "react";
import type { Id } from "../../../convex/_generated/dataModel";
import {
  FolderOpen,
  MoreHorizontal,
  Play,
  List,
  Search,
  WandSparkles,
  X,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { Tooltip as TooltipPrimitive } from "radix-ui";
import { toast } from "sonner";

import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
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
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent } from "@/components/ui/tooltip";
import {
  PromptCategorisationFields,
  type PromptCategorisationValue,
  type PromptEntityOption,
  type PromptGroupOption,
} from "@/components/dashboard/components/PromptCategorisationFields";
import { cn } from "@/lib/utils";
import {
  promptGeneratedByOptions,
  promptIntentCategoryOptions,
  parseSourceUrls,
  promptOptionLabel,
  promptSentimentLensOptions,
  type PromptGeneratedBy,
  type PromptIntentCategory,
  type PromptSentimentLens,
} from "@/lib/prompt-categorisation";
import { EmptyState } from "./components/EmptyState";
import { clickableTableRowClassName } from "./components/InfoTooltip";
import { DataTableFilterDropdown } from "./components/ListFilterDropdown";
import { DashboardTableCardSkeleton } from "./components/LoadingState";
import { DeleteConfirmationDialog } from "./components/DeleteConfirmationDialog";

type PromptRow = {
  id: Id<"prompts">;
  excerpt: string;
  runCount: number;
  sourceDiversity: number;
  topEntities: string[];
  active: boolean;
  entityId?: Id<"trackedEntities">;
  entityName?: string;
  promptGroupId?: Id<"promptGroups">;
  promptGroupName?: string;
  intentCategory: PromptIntentCategory;
  sentimentLens: PromptSentimentLens;
  funnelStage?: PromptCategorisationValue["funnelStage"];
  audience?: string;
  topic?: string;
  priority?: PromptCategorisationValue["priority"];
  generatedBy: PromptGeneratedBy;
  generationRationale?: string;
  sourceUrls: string[];
  latestRunAt?: number;
};

type PromptGroupRow = PromptGroupOption & {
  intentCategory: PromptIntentCategory;
  sentimentLens: PromptSentimentLens;
  promptCount: number;
  activePromptCount: number;
  latestRunAt?: number;
};

type BrowserEngine = "camoufox" | "nodriver" | "playwright";
type ProviderOption = {
  slug: string;
  name: string;
  active: boolean;
};

type PromptSubcategoryGroup = {
  value: string;
  label: string;
  rows: PromptRow[];
};

type PromptEntityGroup = {
  value: string;
  label: string;
  promptCount: number;
  groups: PromptSubcategoryGroup[];
};

const UNASSIGNED_ENTITY_VALUE = "__unassigned_entity__";
const UNGROUPED_PROMPT_VALUE = "__ungrouped_prompts__";

const ALL_VALUE = "__all__";
const NONE_VALUE = "__none__";
const defaultBrowserEngine: BrowserEngine = "camoufox";
const browserEngineOptions: Array<{ value: BrowserEngine; label: string }> = [
  { value: "camoufox", label: "Camoufox" },
  { value: "nodriver", label: "Nodriver" },
  { value: "playwright", label: "Playwright" },
];

function defaultPromptCategorisation(
  entityId?: Id<"trackedEntities"> | null
): PromptCategorisationValue {
  return {
    entityId: entityId ?? undefined,
    intentCategory: "uncategorized",
    sentimentLens: "neutral",
    audience: "",
    topic: "",
    generatedBy: "manual",
    generationRationale: "",
    sourceUrlsText: "",
    active: true,
  };
}

function promptArgsFromForm(
  promptText: string,
  form: PromptCategorisationValue
) {
  return {
    promptText,
    entityId: form.entityId,
    promptGroupId: form.promptGroupId,
    intentCategory: form.intentCategory,
    sentimentLens: form.sentimentLens,
    funnelStage: form.funnelStage,
    audience: form.audience.trim() || undefined,
    topic: form.topic.trim() || undefined,
    priority: form.priority,
    generatedBy: form.generatedBy,
    generationRationale: form.generationRationale.trim() || undefined,
    sourceUrls: parseSourceUrls(form.sourceUrlsText),
    active: form.active,
  };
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

function toggleSelection<T extends string>(
  values: T[],
  value: T,
  checked: boolean
) {
  if (checked) {
    return values.includes(value) ? values : [...values, value];
  }
  return values.filter((item) => item !== value);
}

function titleForIntent(value: PromptIntentCategory) {
  return promptOptionLabel(promptIntentCategoryOptions, value);
}

function titleForLens(value: PromptSentimentLens) {
  return promptOptionLabel(promptSentimentLensOptions, value);
}

function pluralize(count: number, singular: string, plural = `${singular}s`) {
  return `${count} ${count === 1 ? singular : plural}`;
}

function groupPromptsByEntity(rows: PromptRow[]): PromptEntityGroup[] {
  const entityMap = new Map<
    string,
    {
      value: string;
      label: string;
      promptCount: number;
      groupMap: Map<string, PromptSubcategoryGroup>;
    }
  >();

  for (const row of rows) {
    const entityValue = String(row.entityId ?? UNASSIGNED_ENTITY_VALUE);
    const entity = entityMap.get(entityValue) ?? {
      value: entityValue,
      label: row.entityName ?? "Unassigned entity",
      promptCount: 0,
      groupMap: new Map<string, PromptSubcategoryGroup>(),
    };
    const groupValue = String(row.promptGroupId ?? UNGROUPED_PROMPT_VALUE);
    const group = entity.groupMap.get(groupValue) ?? {
      value: groupValue,
      label: row.promptGroupName ?? "Ungrouped prompts",
      rows: [],
    };

    group.rows.push(row);
    entity.groupMap.set(groupValue, group);
    entity.promptCount += 1;
    entityMap.set(entityValue, entity);
  }

  return Array.from(entityMap.values()).map((entity) => ({
    value: entity.value,
    label: entity.label,
    promptCount: entity.promptCount,
    groups: Array.from(entity.groupMap.values()),
  }));
}

function PromptStateBadge({ row }: { row: PromptRow }) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1.5 text-[13px] font-medium",
        row.active ? "text-success" : "text-muted-foreground"
      )}
    >
      <span className="size-1.5 rounded-full bg-current" />
      {row.active ? "Active" : "Inactive"}
    </span>
  );
}

function PromptActions({
  row,
  providerOptions,
  onRun,
  onRunAdvanced,
  onDelete,
}: {
  row: PromptRow;
  providerOptions: ProviderOption[];
  onRun: (promptId: Id<"prompts">, label: string) => Promise<void>;
  onRunAdvanced: (
    promptId: Id<"prompts">,
    label: string,
    providerSlugs: string[],
    browserEngines: BrowserEngine[]
  ) => Promise<boolean>;
  onDelete: (row: PromptRow) => Promise<void>;
}) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [selectedProviderSlugs, setSelectedProviderSlugs] = useState<string[]>(
    []
  );
  const [selectedEngines, setSelectedEngines] = useState<BrowserEngine[]>([
    defaultBrowserEngine,
  ]);
  const [advancedRunning, setAdvancedRunning] = useState(false);
  const enabledProviderOptions = providerOptions.filter(
    (provider) => provider.active
  );
  const canRunAdvanced =
    selectedProviderSlugs.length > 0 &&
    selectedEngines.length > 0 &&
    !advancedRunning;

  const openAdvanced = () => {
    setSelectedProviderSlugs(
      enabledProviderOptions.map((provider) => provider.slug)
    );
    setSelectedEngines([defaultBrowserEngine]);
    setAdvancedOpen(true);
  };

  const runAdvanced = async () => {
    if (!canRunAdvanced) {
      return;
    }

    setAdvancedRunning(true);
    try {
      const didQueue = await onRunAdvanced(
        row.id,
        row.excerpt,
        selectedProviderSlugs,
        selectedEngines
      );
      if (didQueue) {
        setAdvancedOpen(false);
      }
    } finally {
      setAdvancedRunning(false);
    }
  };

  return (
    <>
      <DropdownMenu>
        <Tooltip>
          <DropdownMenuTrigger asChild>
            <TooltipPrimitive.Trigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`Actions for ${row.excerpt}`}
                onClick={(event) => event.stopPropagation()}
              >
                <MoreHorizontal />
              </Button>
            </TooltipPrimitive.Trigger>
          </DropdownMenuTrigger>
          <TooltipContent>Actions</TooltipContent>
        </Tooltip>
        <DropdownMenuContent
          align="end"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <DropdownMenuGroup>
            <DropdownMenuItem onClick={() => void onRun(row.id, row.excerpt)}>
              <Play />
              Run
            </DropdownMenuItem>
            <DropdownMenuItem onClick={openAdvanced}>
              <SlidersHorizontal />
              Advanced
            </DropdownMenuItem>
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuItem
              variant="destructive"
              onClick={() => setDeleteOpen(true)}
            >
              Delete
            </DropdownMenuItem>
          </DropdownMenuGroup>
        </DropdownMenuContent>
      </DropdownMenu>
      <DeleteConfirmationDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        title="Delete prompt?"
        description={`This will permanently delete "${row.excerpt}".`}
        confirmLabel="Delete prompt"
        onConfirm={() => onDelete(row)}
      />

      <Dialog open={advancedOpen} onOpenChange={setAdvancedOpen}>
        <DialogContent onClick={(event) => event.stopPropagation()}>
          <DialogHeader>
            <DialogTitle>Advanced run</DialogTitle>
            <DialogDescription>
              Select enabled providers and browser engines to queue parallel
              runs.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="text-sm font-medium">Providers</legend>
              {enabledProviderOptions.length ? (
                enabledProviderOptions.map((provider) => {
                  const inputId = `advanced-provider-${String(row.id)}-${provider.slug}`;
                  return (
                    <div
                      key={provider.slug}
                      className="flex min-w-0 items-center gap-2 rounded-md border p-2"
                    >
                      <Checkbox
                        id={inputId}
                        checked={selectedProviderSlugs.includes(provider.slug)}
                        onCheckedChange={(checked) =>
                          setSelectedProviderSlugs((current) =>
                            toggleSelection(
                              current,
                              provider.slug,
                              checked === true
                            )
                          )
                        }
                      />
                      <Label
                        htmlFor={inputId}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="truncate">{provider.name}</span>
                      </Label>
                    </div>
                  );
                })
              ) : (
                <p className="text-muted-foreground text-sm">
                  No enabled providers.
                </p>
              )}
            </fieldset>

            <fieldset className="flex min-w-0 flex-col gap-2">
              <legend className="text-sm font-medium">Engines</legend>
              {browserEngineOptions.map((engine) => {
                const inputId = `advanced-engine-${String(row.id)}-${engine.value}`;
                return (
                  <div
                    key={engine.value}
                    className="flex min-w-0 items-center gap-2 rounded-md border p-2"
                  >
                    <Checkbox
                      id={inputId}
                      checked={selectedEngines.includes(engine.value)}
                      onCheckedChange={(checked) =>
                        setSelectedEngines((current) =>
                          toggleSelection(
                            current,
                            engine.value,
                            checked === true
                          )
                        )
                      }
                    />
                    <Label
                      htmlFor={inputId}
                      className="min-w-0 flex-1 cursor-pointer"
                    >
                      <span className="truncate">{engine.label}</span>
                    </Label>
                  </div>
                );
              })}
            </fieldset>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setAdvancedOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!canRunAdvanced}
              onClick={() => void runAdvanced()}
            >
              <Play data-icon="inline-start" />
              Run
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}

function handleRowKeyDown(
  event: KeyboardEvent<HTMLTableRowElement>,
  promptId: Id<"prompts">,
  onSelectPrompt: (value: Id<"prompts"> | null) => void
) {
  if (event.target !== event.currentTarget) return;
  if (event.key !== "Enter" && event.key !== " ") return;

  event.preventDefault();
  onSelectPrompt(promptId);
}

type PromptTableProps = {
  providerOptions: ProviderOption[];
  selectedPromptId: Id<"prompts"> | null;
  selectedPromptIds: Id<"prompts">[];
  onSelectedPromptIds: (value: Id<"prompts">[]) => void;
  onSelectPrompt: (value: Id<"prompts"> | null) => void;
  onRun: (promptId: Id<"prompts">, label: string) => Promise<void>;
  onRunAdvanced: (
    promptId: Id<"prompts">,
    label: string,
    providerSlugs: string[],
    browserEngines: BrowserEngine[]
  ) => Promise<boolean>;
  onDelete: (row: PromptRow) => Promise<void>;
};

const PROMPT_TABLE_COLUMN_COUNT = 9;

function PromptSelection({
  entity,
  selectedPromptIds,
  onSelectedPromptIds,
  label,
}: Pick<PromptTableProps, "selectedPromptIds" | "onSelectedPromptIds"> & {
  entity: PromptEntityGroup;
  label: string;
}) {
  const ids = new Set(
    entity.groups.flatMap((group) => group.rows.map((row) => row.id))
  );
  const count = selectedPromptIds.filter((id) => ids.has(id)).length;

  return (
    <Checkbox
      aria-label={label}
      className="border-muted-foreground/75"
      checked={count === ids.size ? true : count > 0 ? "indeterminate" : false}
      onCheckedChange={(checked) =>
        onSelectedPromptIds(
          checked === true
            ? [...new Set([...selectedPromptIds, ...ids])]
            : selectedPromptIds.filter((id) => !ids.has(id))
        )
      }
    />
  );
}

function PromptGroupedTable({
  entity,
  flat = false,
  providerOptions,
  selectedPromptId,
  selectedPromptIds,
  onSelectedPromptIds,
  onSelectPrompt,
  onRun,
  onRunAdvanced,
  onDelete,
}: PromptTableProps & {
  entity: PromptEntityGroup;
  flat?: boolean;
}) {
  const showGroupNames =
    entity.groups.length > 1 ||
    entity.groups[0].value !== UNGROUPED_PROMPT_VALUE;
  return (
    <Table className="table-fixed @max-[54rem]:block">
      <TableHeader className="bg-muted/55 text-muted-foreground text-xs @max-[54rem]:block [&_th]:text-inherit">
        <TableRow className="hover:bg-transparent @max-[54rem]:flex @max-[54rem]:items-center">
          <TableHead className="w-11 pl-4 @max-[54rem]:flex @max-[54rem]:items-center">
            {flat && (
              <PromptSelection
                entity={entity}
                label="Select all visible prompts"
                selectedPromptIds={selectedPromptIds}
                onSelectedPromptIds={onSelectedPromptIds}
              />
            )}
          </TableHead>
          <TableHead className="@max-[54rem]:h-auto">Prompt</TableHead>
          <TableHead className="w-[150px] @max-[54rem]:sr-only">
            Intent
          </TableHead>
          <TableHead className="w-[105px] @max-[54rem]:sr-only">Lens</TableHead>
          <TableHead className="w-16 text-right @max-[54rem]:sr-only">
            Runs
          </TableHead>
          <TableHead className="w-20 text-right @max-[54rem]:sr-only">
            Sources
          </TableHead>
          <TableHead className="w-20 text-right @max-[54rem]:sr-only">
            Entities
          </TableHead>
          <TableHead className="w-28 pl-7 @max-[54rem]:sr-only">
            State
          </TableHead>
          <TableHead className="w-12 @max-[54rem]:sr-only" />
        </TableRow>
      </TableHeader>
      <TableBody className="@max-[54rem]:block">
        {entity.groups.map((group) => (
          <Fragment key={group.value}>
            {showGroupNames && (
              <TableRow className="bg-muted/25 hover:bg-muted/25 @max-[54rem]:block">
                <TableCell
                  colSpan={PROMPT_TABLE_COLUMN_COUNT}
                  className="px-4 @max-[54rem]:block"
                >
                  <div className="flex items-center gap-2 text-[13px]">
                    <FolderOpen className="text-muted-foreground size-4 shrink-0" />
                    <span className="truncate font-medium">{group.label}</span>
                    <span className="text-muted-foreground text-xs">
                      {pluralize(group.rows.length, "prompt")}
                    </span>
                  </div>
                </TableCell>
              </TableRow>
            )}
            {group.rows.map((row) => (
              <TableRow
                key={String(row.id)}
                tabIndex={0}
                aria-label={`Open prompt details for ${row.excerpt}`}
                aria-selected={selectedPromptId === row.id}
                className={cn(
                  clickableTableRowClassName,
                  "@max-[54rem]:grid @max-[54rem]:grid-cols-[1rem_minmax(0,1fr)_auto] @max-[54rem]:items-start @max-[54rem]:gap-x-3 @max-[54rem]:px-4 @max-[54rem]:py-4 @max-[54rem]:[&>td]:p-0",
                  (selectedPromptId === row.id ||
                    selectedPromptIds.includes(row.id)) &&
                    "bg-accent/65 hover:bg-accent"
                )}
                onClick={() => onSelectPrompt(row.id)}
                onKeyDown={(event) =>
                  handleRowKeyDown(event, row.id, onSelectPrompt)
                }
              >
                <TableCell
                  className="pl-4 @max-[54rem]:mt-0.5"
                  onClick={(event) => event.stopPropagation()}
                >
                  <Checkbox
                    className="border-muted-foreground/75"
                    aria-label={`Select ${row.excerpt}`}
                    checked={selectedPromptIds.includes(row.id)}
                    onCheckedChange={(checked) =>
                      onSelectedPromptIds(
                        toggleSelection(
                          selectedPromptIds,
                          row.id,
                          checked === true
                        )
                      )
                    }
                  />
                </TableCell>
                <TableCell className="py-4 whitespace-normal">
                  <div className="line-clamp-2 font-medium wrap-anywhere">
                    {row.excerpt}
                  </div>
                  {(row.audience || row.topic) && (
                    <div className="text-muted-foreground mt-1 text-xs wrap-anywhere">
                      {[row.audience, row.topic].filter(Boolean).join(" · ")}
                    </div>
                  )}
                  <div className="text-muted-foreground mt-1 text-xs @[54rem]:hidden">
                    {titleForIntent(row.intentCategory)} ·{" "}
                    {titleForLens(row.sentimentLens)}
                  </div>
                  <div className="text-muted-foreground mt-2 flex flex-wrap gap-x-3 text-xs tabular-nums @[54rem]:hidden">
                    <span>{pluralize(row.runCount, "run")}</span>
                    <span>{pluralize(row.sourceDiversity, "source")}</span>
                    <span>
                      {pluralize(row.topEntities.length, "entity", "entities")}
                    </span>
                  </div>
                </TableCell>
                <TableCell className="text-muted-foreground text-[13px] @max-[54rem]:hidden">
                  {titleForIntent(row.intentCategory)}
                </TableCell>
                <TableCell className="text-muted-foreground text-[13px] @max-[54rem]:hidden">
                  {titleForLens(row.sentimentLens)}
                </TableCell>
                <TableCell className="text-right tabular-nums @max-[54rem]:hidden">
                  {row.runCount}
                </TableCell>
                <TableCell className="text-right tabular-nums @max-[54rem]:hidden">
                  {row.sourceDiversity}
                </TableCell>
                <TableCell className="text-right tabular-nums @max-[54rem]:hidden">
                  {row.topEntities.length}
                </TableCell>
                <TableCell className="pl-7 @max-[54rem]:col-start-2 @max-[54rem]:mt-2">
                  <PromptStateBadge row={row} />
                </TableCell>
                <TableCell className="text-muted-foreground pr-4 text-right @max-[54rem]:col-start-3 @max-[54rem]:row-start-1 @max-[54rem]:-mt-1">
                  <PromptActions
                    row={row}
                    providerOptions={providerOptions}
                    onRun={onRun}
                    onRunAdvanced={onRunAdvanced}
                    onDelete={onDelete}
                  />
                </TableCell>
              </TableRow>
            ))}
          </Fragment>
        ))}
      </TableBody>
    </Table>
  );
}

type PromptEntityAccordionProps = PromptTableProps & {
  groups: PromptEntityGroup[];
};

function PromptEntityAccordion({
  groups,
  ...tableProps
}: PromptEntityAccordionProps) {
  if (groups.length === 1 && groups[0].value === UNASSIGNED_ENTITY_VALUE) {
    return <PromptGroupedTable flat entity={groups[0]} {...tableProps} />;
  }

  const entityValues = groups.map((group) => group.value);
  return (
    <Accordion
      key={entityValues.join("|")}
      type="multiple"
      defaultValue={entityValues}
    >
      {groups.map((entity) => {
        const groupCount = entity.groups.filter(
          (group) => group.value !== UNGROUPED_PROMPT_VALUE
        ).length;
        return (
          <AccordionItem key={entity.value} value={entity.value}>
            <div className="flex items-center gap-5 px-4 [&>h3]:min-w-0 [&>h3]:flex-1">
              <PromptSelection
                entity={entity}
                label={`Select all prompts for ${entity.label}`}
                {...tableProps}
              />
              <AccordionTrigger className="min-w-0 py-3.5">
                <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                  <span className="truncate font-semibold">{entity.label}</span>
                  <span className="text-muted-foreground text-xs font-normal">
                    {pluralize(entity.promptCount, "prompt")}
                    {groupCount > 0 && ` · ${pluralize(groupCount, "group")}`}
                  </span>
                </span>
              </AccordionTrigger>
            </div>
            <AccordionContent className="border-t pb-0">
              <PromptGroupedTable entity={entity} {...tableProps} />
            </AccordionContent>
          </AccordionItem>
        );
      })}
    </Accordion>
  );
}

function PromptGroupTable({
  groups,
  onRunGroup,
}: {
  groups: PromptGroupRow[];
  onRunGroup: (group: PromptGroupRow) => Promise<void>;
}) {
  return (
    <Table className="table-fixed">
      <TableHeader className="bg-muted/55 text-muted-foreground text-xs [&_th]:text-inherit">
        <TableRow className="hover:bg-transparent">
          <TableHead className="pl-4">Prompt group</TableHead>
          <TableHead className="w-[150px] @max-[54rem]:hidden">
            Intent
          </TableHead>
          <TableHead className="w-[105px] @max-[54rem]:hidden">Lens</TableHead>
          <TableHead className="w-20 text-right @max-[54rem]:hidden">
            Prompts
          </TableHead>
          <TableHead className="w-20 text-right @max-[54rem]:hidden">
            Active
          </TableHead>
          <TableHead className="w-32 pl-7 @max-[54rem]:hidden">
            Last run
          </TableHead>
          <TableHead className="w-12" />
        </TableRow>
      </TableHeader>
      <TableBody>
        {groups.map((group) => (
          <TableRow key={String(group._id)}>
            <TableCell className="py-4 pl-4">
              <div className="flex min-w-0 items-center gap-2">
                <FolderOpen className="text-muted-foreground size-4 shrink-0" />
                <div className="min-w-0">
                  <div className="font-medium wrap-anywhere whitespace-normal">
                    {group.name}
                  </div>
                  {group.entityId ? (
                    <div className="text-muted-foreground text-xs">
                      Entity scoped
                    </div>
                  ) : null}
                  <div className="text-muted-foreground mt-1 text-xs whitespace-normal @[54rem]:hidden">
                    {titleForIntent(group.intentCategory)} ·{" "}
                    {titleForLens(group.sentimentLens)}
                    <div className="mt-1 tabular-nums">
                      {group.activePromptCount} of{" "}
                      {pluralize(group.promptCount, "prompt")} active · Last run{" "}
                      {formatFreshness(group.latestRunAt)}
                    </div>
                  </div>
                </div>
              </div>
            </TableCell>
            <TableCell className="text-muted-foreground text-[13px] @max-[54rem]:hidden">
              {titleForIntent(group.intentCategory)}
            </TableCell>
            <TableCell className="text-muted-foreground text-[13px] @max-[54rem]:hidden">
              {titleForLens(group.sentimentLens)}
            </TableCell>
            <TableCell className="text-right tabular-nums @max-[54rem]:hidden">
              {group.promptCount}
            </TableCell>
            <TableCell className="text-right tabular-nums @max-[54rem]:hidden">
              {group.activePromptCount}
            </TableCell>
            <TableCell className="pl-7 @max-[54rem]:hidden">
              {formatFreshness(group.latestRunAt)}
            </TableCell>
            <TableCell className="pr-4 text-right">
              <Tooltip>
                <TooltipPrimitive.Trigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    aria-label={`Run ${group.name}`}
                    onClick={() => void onRunGroup(group)}
                  >
                    <Play />
                  </Button>
                </TooltipPrimitive.Trigger>
                <TooltipContent>Run group</TooltipContent>
              </Tooltip>
            </TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

export function PromptsPage({
  loading = false,
  searchValue = "",
  onSearchValue,
  rows,
  promptGroups,
  entities,
  providers,
  contextEntityId,
  selectedPromptId,
  onSelectPrompt,
  createOpen,
  onCreateOpenChange,
  onCreatePrompt,
  onUpdatePrompt,
  onDeletePrompt,
  onTriggerSelectedNow,
  onTriggerPromptGroupNow,
  onQueueEntityPromptGeneration,
}: {
  loading?: boolean;
  searchValue?: string;
  onSearchValue?: (value: string) => void;
  rows: PromptRow[];
  promptGroups: PromptGroupRow[];
  entities: PromptEntityOption[];
  providers: ProviderOption[];
  contextEntityId?: Id<"trackedEntities"> | null;
  selectedPromptId: Id<"prompts"> | null;
  onSelectPrompt: (value: Id<"prompts"> | null) => void;
  createOpen?: boolean;
  onCreateOpenChange?: (open: boolean) => void;
  onCreatePrompt: (
    args: ReturnType<typeof promptArgsFromForm>
  ) => Promise<Id<"prompts">>;
  onUpdatePrompt: (args: {
    id: Id<"prompts">;
    promptGroupId?: Id<"promptGroups"> | null;
    active?: boolean;
  }) => Promise<Id<"prompts">>;
  onDeletePrompt: (args: { id: Id<"prompts"> }) => Promise<Id<"prompts">>;
  onTriggerSelectedNow: (args: {
    promptIds: Array<Id<"prompts">>;
    label?: string;
    browserEngine?: BrowserEngine;
    providerSlugs?: string[];
  }) => Promise<{ queuedCount: number }>;
  onTriggerPromptGroupNow: (args: {
    promptGroupId: Id<"promptGroups">;
    label?: string;
    browserEngine?: BrowserEngine;
  }) => Promise<{ queuedCount: number }>;
  onQueueEntityPromptGeneration: (args: {
    entityId: Id<"trackedEntities">;
    websiteUrl?: string;
    researchSummary?: string;
  }) => Promise<Id<"entityPromptGenerationRuns">>;
}) {
  const [internalCreateOpen, setInternalCreateOpen] = useState(false);
  const [newPromptText, setNewPromptText] = useState("");
  const [newPromptForm, setNewPromptForm] = useState(() =>
    defaultPromptCategorisation(contextEntityId)
  );
  const [viewMode, setViewMode] = useState<"prompts" | "groups">("prompts");
  const [entityFilter, setEntityFilter] = useState(
    contextEntityId ?? ALL_VALUE
  );
  const [groupFilter, setGroupFilter] = useState(ALL_VALUE);
  const [intentFilter, setIntentFilter] = useState(ALL_VALUE);
  const [lensFilter, setLensFilter] = useState(ALL_VALUE);
  const [sourceFilter, setSourceFilter] = useState(ALL_VALUE);
  const [selectedPromptIds, setSelectedPromptIds] = useState<Id<"prompts">[]>(
    []
  );
  const [bulkGroupId, setBulkGroupId] = useState<string>(NONE_VALUE);
  const [generationOpen, setGenerationOpen] = useState(false);
  const [generationEntityId, setGenerationEntityId] = useState<string>(
    contextEntityId ?? ""
  );
  const [generationWebsiteUrl, setGenerationWebsiteUrl] = useState("");
  const [generationResearchSummary, setGenerationResearchSummary] =
    useState("");
  const isCreateOpen = createOpen ?? internalCreateOpen;
  const setCreateOpen = onCreateOpenChange ?? setInternalCreateOpen;

  useEffect(() => {
    setEntityFilter(contextEntityId ?? ALL_VALUE);
    setGroupFilter(ALL_VALUE);
    setNewPromptForm((current) => {
      const nextEntityId = contextEntityId ?? undefined;
      if (current.entityId === nextEntityId) {
        return current;
      }
      return {
        ...current,
        entityId: nextEntityId,
        promptGroupId: undefined,
      };
    });
    setGenerationEntityId(contextEntityId ?? "");
  }, [contextEntityId]);
  const entityFilterOptions = [
    ...entities.map((entity) => ({
      value: entity._id,
      label: entity.name,
    })),
  ];
  const groupFilterOptions = [
    ...promptGroups
      .filter(
        (group) =>
          entityFilter === ALL_VALUE ||
          group.entityId === entityFilter ||
          !group.entityId
      )
      .map((group) => ({
        value: group._id,
        label: group.name,
      })),
  ];
  const intentFilterOptions = [...promptIntentCategoryOptions];
  const lensFilterOptions = [...promptSentimentLensOptions];
  const sourceFilterOptions = [...promptGeneratedByOptions];
  const filteredRows = useMemo(
    () =>
      rows.filter((row) => {
        if (entityFilter !== ALL_VALUE && row.entityId !== entityFilter) {
          return false;
        }
        if (groupFilter !== ALL_VALUE && row.promptGroupId !== groupFilter) {
          return false;
        }
        if (intentFilter !== ALL_VALUE && row.intentCategory !== intentFilter) {
          return false;
        }
        if (lensFilter !== ALL_VALUE && row.sentimentLens !== lensFilter) {
          return false;
        }
        if (sourceFilter !== ALL_VALUE && row.generatedBy !== sourceFilter) {
          return false;
        }
        return true;
      }),
    [entityFilter, groupFilter, intentFilter, lensFilter, rows, sourceFilter]
  );

  const groupedPromptRows = useMemo(
    () => groupPromptsByEntity(filteredRows),
    [filteredRows]
  );

  // Bulk actions can only target prompts that still match the current view.
  useEffect(() => {
    setSelectedPromptIds((previous) => {
      if (!previous.length) return previous;
      if (viewMode !== "prompts") return [];
      const visible = new Set(filteredRows.map((row) => row.id));
      const next = previous.filter((id) => visible.has(id));
      return next.length === previous.length ? previous : next;
    });
  }, [filteredRows, viewMode]);

  const search = searchValue.trim().toLowerCase();
  const filteredGroups = useMemo(
    () =>
      promptGroups.filter((group) => {
        if (search && !group.name.toLowerCase().includes(search)) return false;
        if (entityFilter !== ALL_VALUE && group.entityId !== entityFilter) {
          return false;
        }
        if (groupFilter !== ALL_VALUE && group._id !== groupFilter) {
          return false;
        }
        if (
          intentFilter !== ALL_VALUE &&
          group.intentCategory !== intentFilter
        ) {
          return false;
        }
        if (lensFilter !== ALL_VALUE && group.sentimentLens !== lensFilter) {
          return false;
        }
        return true;
      }),
    [entityFilter, groupFilter, intentFilter, lensFilter, promptGroups, search]
  );

  const isPromptView = viewMode === "prompts";
  const hasFilters =
    Boolean(search) ||
    [
      entityFilter,
      groupFilter,
      intentFilter,
      lensFilter,
      ...(isPromptView ? [sourceFilter] : []),
    ].some((value) => value !== ALL_VALUE);
  const clearFilters = () => {
    onSearchValue?.("");
    setEntityFilter(ALL_VALUE);
    setGroupFilter(ALL_VALUE);
    setIntentFilter(ALL_VALUE);
    setLensFilter(ALL_VALUE);
    setSourceFilter(ALL_VALUE);
  };

  const queuePrompt = async (promptId: Id<"prompts">, label: string) => {
    try {
      const result = await onTriggerSelectedNow({
        promptIds: [promptId],
        label,
        browserEngine: defaultBrowserEngine,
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

  const queueAdvancedPrompt = async (
    promptId: Id<"prompts">,
    label: string,
    providerSlugs: string[],
    browserEngines: BrowserEngine[]
  ) => {
    if (!providerSlugs.length) {
      toast.error("Select at least one provider.");
      return false;
    }
    if (!browserEngines.length) {
      toast.error("Select at least one engine.");
      return false;
    }

    try {
      const results = await Promise.all(
        browserEngines.map((browserEngine) =>
          onTriggerSelectedNow({
            promptIds: [promptId],
            label,
            browserEngine,
            providerSlugs,
          })
        )
      );
      const queuedCount = results.reduce(
        (sum, result) => sum + result.queuedCount,
        0
      );
      toast.success(
        queuedCount === 1 ? "Run queued." : `Queued ${queuedCount} runs.`
      );
      return true;
    } catch (error) {
      toast.error(errorMessage(error));
      return false;
    }
  };

  const removePrompt = async (row: PromptRow) => {
    try {
      await onDeletePrompt({ id: row.id });
      setSelectedPromptIds((current) =>
        current.filter((promptId) => promptId !== row.id)
      );
      toast.success("Prompt deleted.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const createPrompt = async () => {
    const promptText = newPromptText.trim();
    if (!promptText) {
      toast.error("Prompt text is required.");
      return;
    }

    try {
      await onCreatePrompt(promptArgsFromForm(promptText, newPromptForm));
      setNewPromptText("");
      setNewPromptForm(defaultPromptCategorisation(contextEntityId));
      setCreateOpen(false);
      toast.success("Prompt created.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const bulkRunSelected = async () => {
    if (!selectedPromptIds.length) return;
    try {
      const result = await onTriggerSelectedNow({
        promptIds: selectedPromptIds,
        label: "Selected prompts",
        browserEngine: defaultBrowserEngine,
      });
      toast.success(`Queued ${result.queuedCount} runs.`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const bulkArchive = async () => {
    try {
      await Promise.all(
        selectedPromptIds.map((id) => onUpdatePrompt({ id, active: false }))
      );
      toast.success(`Archived ${selectedPromptIds.length} prompts.`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const bulkDelete = async () => {
    const idsToDelete = selectedPromptIds;
    if (!idsToDelete.length) return;

    try {
      await Promise.all(idsToDelete.map((id) => onDeletePrompt({ id })));
      setSelectedPromptIds((current) =>
        current.filter((promptId) => !idsToDelete.includes(promptId))
      );
      if (selectedPromptId && idsToDelete.includes(selectedPromptId)) {
        onSelectPrompt(null);
      }
      toast.success(`Deleted ${idsToDelete.length} prompts.`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const bulkMove = async () => {
    try {
      await Promise.all(
        selectedPromptIds.map((id) =>
          onUpdatePrompt({
            id,
            promptGroupId:
              bulkGroupId === NONE_VALUE
                ? null
                : (bulkGroupId as Id<"promptGroups">),
          })
        )
      );
      toast.success(`Moved ${selectedPromptIds.length} prompts.`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const runGroup = async (group: PromptGroupRow) => {
    try {
      const result = await onTriggerPromptGroupNow({
        promptGroupId: group._id,
        label: group.name,
        browserEngine: defaultBrowserEngine,
      });
      toast.success(`Queued ${result.queuedCount} runs.`);
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  const queueGeneration = async () => {
    if (!generationEntityId) {
      toast.error("Select an entity.");
      return;
    }
    try {
      await onQueueEntityPromptGeneration({
        entityId: generationEntityId as Id<"trackedEntities">,
        websiteUrl: generationWebsiteUrl.trim() || undefined,
        researchSummary: generationResearchSummary.trim() || undefined,
      });
      setGenerationOpen(false);
      setGenerationWebsiteUrl("");
      setGenerationResearchSummary("");
      toast.success("Prompt generation queued.");
    } catch (error) {
      toast.error(errorMessage(error));
    }
  };

  return (
    <div className="flex min-w-0 flex-col gap-4 py-4 md:gap-6 md:py-6">
      <div className="min-w-0 px-4 lg:px-6">
        {loading ? (
          <DashboardTableCardSkeleton
            titleWidth="w-24"
            controlsWidth="w-[420px]"
            rows={6}
            columns={8}
          />
        ) : (
          <div className="@container flex min-w-0 flex-col gap-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div
                role="group"
                aria-label="View"
                className="flex items-center gap-5"
              >
                {(
                  [
                    ["prompts", "Prompts", List, filteredRows.length],
                    ["groups", "Groups", FolderOpen, filteredGroups.length],
                  ] as const
                ).map(([mode, label, Icon, count]) => (
                  <Button
                    key={mode}
                    type="button"
                    variant="ghost"
                    aria-label={label}
                    aria-pressed={viewMode === mode}
                    className="text-muted-foreground hover:text-foreground aria-pressed:border-b-sidebar-primary aria-pressed:text-foreground h-9 gap-2 rounded-none border-b-2 px-0 hover:bg-transparent dark:hover:bg-transparent"
                    onClick={() => setViewMode(mode)}
                  >
                    <Icon />
                    {label}
                    <span className="text-muted-foreground text-xs tabular-nums">
                      {count}
                    </span>
                  </Button>
                ))}
              </div>
              <div className="flex min-w-0 items-center gap-2 @max-[44rem]:w-full @max-[30rem]:flex-wrap">
                {onSearchValue && (
                  <div className="relative min-w-0 flex-1 @max-[30rem]:basis-full @[44rem]:w-60">
                    <Search className="text-muted-foreground pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2" />
                    <Input
                      type="text"
                      aria-label={
                        isPromptView ? "Search prompts" : "Search groups"
                      }
                      placeholder={
                        isPromptView ? "Search prompts…" : "Search groups…"
                      }
                      value={searchValue}
                      onChange={(event) => onSearchValue(event.target.value)}
                      onKeyDown={(event) => {
                        if (event.key === "Escape") onSearchValue("");
                      }}
                      className="bg-card h-8 pr-8 pl-8 text-sm"
                    />
                    {searchValue && (
                      <Button
                        variant="ghost"
                        size="icon-xs"
                        aria-label="Clear search"
                        className="absolute top-1/2 right-1 -translate-y-1/2"
                        onClick={() => onSearchValue("")}
                      >
                        <X />
                      </Button>
                    )}
                  </div>
                )}
                <DataTableFilterDropdown
                  className="h-8 min-w-0 gap-1.5 px-3"
                  label={isPromptView ? "Filter prompts" : "Filter groups"}
                  groups={[
                    {
                      label: "Entity",
                      values: entityFilter === ALL_VALUE ? [] : [entityFilter],
                      options: entityFilterOptions,
                      selectionMode: "single",
                      emptyText: "No entities",
                      onValuesChange: (values) => {
                        setEntityFilter(values[0] ?? ALL_VALUE);
                        setGroupFilter(ALL_VALUE);
                      },
                    },
                    {
                      label: "Group",
                      values: groupFilter === ALL_VALUE ? [] : [groupFilter],
                      options: groupFilterOptions,
                      selectionMode: "single",
                      emptyText: "No groups",
                      onValuesChange: (values) =>
                        setGroupFilter(values[0] ?? ALL_VALUE),
                    },
                    {
                      label: "Intent",
                      values: intentFilter === ALL_VALUE ? [] : [intentFilter],
                      options: intentFilterOptions,
                      selectionMode: "single",
                      onValuesChange: (values) =>
                        setIntentFilter(values[0] ?? ALL_VALUE),
                    },
                    {
                      label: "Lens",
                      values: lensFilter === ALL_VALUE ? [] : [lensFilter],
                      options: lensFilterOptions,
                      selectionMode: "single",
                      onValuesChange: (values) =>
                        setLensFilter(values[0] ?? ALL_VALUE),
                    },
                    ...(isPromptView
                      ? [
                          {
                            label: "Source",
                            values:
                              sourceFilter === ALL_VALUE ? [] : [sourceFilter],
                            options: sourceFilterOptions,
                            selectionMode: "single" as const,
                            onValuesChange: (values: string[]) =>
                              setSourceFilter(values[0] ?? ALL_VALUE),
                          },
                        ]
                      : []),
                  ]}
                />
                <Button
                  type="button"
                  variant="outline"
                  className="h-8 text-[13px]"
                  onClick={() => {
                    setGenerationEntityId(
                      entities.find((entity) => entity.active)?._id ?? ""
                    );
                    setGenerationOpen(true);
                  }}
                >
                  <WandSparkles data-icon="inline-start" />
                  Generate
                </Button>
              </div>
            </div>
            {isPromptView && selectedPromptIds.length ? (
              <div className="bg-card flex flex-wrap items-center gap-2 rounded-lg border p-3">
                <div className="text-muted-foreground flex h-8 items-center text-sm">
                  {selectedPromptIds.length} selected
                  <Button
                    className="ml-1"
                    size="icon-xs"
                    variant="ghost"
                    aria-label="Clear selection"
                    onClick={() => setSelectedPromptIds([])}
                  >
                    <X />
                  </Button>
                </div>
                <Button
                  type="button"
                  size="sm"
                  onClick={() => void bulkRunSelected()}
                >
                  <Play data-icon="inline-start" />
                  Run selected
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void bulkArchive()}
                >
                  Archive
                </Button>
                <DeleteConfirmationDialog
                  title="Delete selected prompts?"
                  description={`This will permanently delete ${pluralize(
                    selectedPromptIds.length,
                    "selected prompt"
                  )}.`}
                  confirmLabel="Delete selected"
                  onConfirm={bulkDelete}
                >
                  <Button type="button" variant="destructive" size="sm">
                    <Trash2 data-icon="inline-start" />
                    Delete selected
                  </Button>
                </DeleteConfirmationDialog>
                <Select value={bulkGroupId} onValueChange={setBulkGroupId}>
                  <SelectTrigger
                    size="sm"
                    aria-label="Move to group"
                    className="w-[180px]"
                  >
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectGroup>
                      <SelectItem value={NONE_VALUE}>No group</SelectItem>
                      {promptGroups.map((group) => (
                        <SelectItem key={String(group._id)} value={group._id}>
                          {group.name}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  </SelectContent>
                </Select>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  onClick={() => void bulkMove()}
                >
                  Move
                </Button>
              </div>
            ) : null}
            {(isPromptView ? filteredRows : filteredGroups).length === 0 ? (
              hasFilters ? (
                <EmptyState
                  compact
                  title={
                    isPromptView
                      ? "No prompts match the current filters."
                      : "No prompt groups match the current filters."
                  }
                  description="Try a different search or clear the filters."
                  actionLabel="Clear search and filters"
                  onAction={clearFilters}
                />
              ) : isPromptView ? (
                <EmptyState
                  title="No prompts yet"
                  description="Add a question to track how AI providers answer it."
                  actionLabel="New prompt"
                  onAction={() => setCreateOpen(true)}
                />
              ) : (
                <EmptyState
                  title="No prompt groups yet"
                  description="Groups organize related questions so you can run them together."
                  actionLabel="View prompts"
                  onAction={() => setViewMode("prompts")}
                />
              )
            ) : (
              <div className="bg-card min-w-0 overflow-hidden rounded-xl border">
                {!isPromptView ? (
                  <PromptGroupTable
                    groups={filteredGroups}
                    onRunGroup={runGroup}
                  />
                ) : (
                  <PromptEntityAccordion
                    groups={groupedPromptRows}
                    providerOptions={providers}
                    selectedPromptId={selectedPromptId}
                    selectedPromptIds={selectedPromptIds}
                    onSelectedPromptIds={setSelectedPromptIds}
                    onSelectPrompt={onSelectPrompt}
                    onRun={queuePrompt}
                    onRunAdvanced={queueAdvancedPrompt}
                    onDelete={removePrompt}
                  />
                )}
              </div>
            )}
          </div>
        )}
      </div>

      <Dialog open={isCreateOpen} onOpenChange={setCreateOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-3xl">
          <DialogHeader>
            <DialogTitle>New prompt</DialogTitle>
            <DialogDescription>
              Add a prompt with GEO/AEO categorisation metadata.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex flex-col gap-2">
              <Label htmlFor="prompt-text">Prompt text</Label>
              <Textarea
                id="prompt-text"
                value={newPromptText}
                onChange={(event) => setNewPromptText(event.target.value)}
                placeholder="Ask about your brand, product, or category..."
                rows={6}
              />
            </div>
            <PromptCategorisationFields
              value={newPromptForm}
              entities={entities}
              promptGroups={promptGroups}
              onChange={setNewPromptForm}
            />
          </div>
          <DialogFooter>
            <Button onClick={() => void createPrompt()}>Create prompt</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={generationOpen} onOpenChange={setGenerationOpen}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Generate prompt groups</DialogTitle>
            <DialogDescription>
              Queue Codex to analyse the entity and draft editable prompt
              groups.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4">
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="generation-entity">Entity</Label>
              <Select
                value={generationEntityId || NONE_VALUE}
                onValueChange={(value) =>
                  setGenerationEntityId(value === NONE_VALUE ? "" : value)
                }
              >
                <SelectTrigger id="generation-entity" className="w-full">
                  <SelectValue placeholder="Select entity" />
                </SelectTrigger>
                <SelectContent>
                  <SelectGroup>
                    <SelectItem value={NONE_VALUE}>Select entity</SelectItem>
                    {entities
                      .filter((entity) => entity.active)
                      .map((entity) => (
                        <SelectItem key={String(entity._id)} value={entity._id}>
                          {entity.name}
                        </SelectItem>
                      ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="generation-website">Website URL</Label>
              <Input
                id="generation-website"
                value={generationWebsiteUrl}
                onChange={(event) =>
                  setGenerationWebsiteUrl(event.target.value)
                }
                placeholder="https://example.com"
              />
            </div>
            <div className="flex min-w-0 flex-col gap-2">
              <Label htmlFor="generation-research">Research notes</Label>
              <Textarea
                id="generation-research"
                value={generationResearchSummary}
                onChange={(event) =>
                  setGenerationResearchSummary(event.target.value)
                }
                rows={5}
              />
            </div>
          </div>
          <DialogFooter>
            <Button type="button" onClick={() => void queueGeneration()}>
              Queue generation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
