import { ArrowUpRightIcon, ExternalLinkIcon } from "lucide-react";
import type { Id } from "../../../convex/_generated/dataModel";

import { Badge } from "@/components/ui/badge";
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
import { cn } from "@/lib/utils";
import { statusTone } from "@/lib/statusTone";
import { InlineEmpty } from "./components/EmptyState";
import { clickableTableRowClassName } from "./components/InfoTooltip";
import type { EntityMentionRow, EntityRow } from "./EntitiesPage";

type EntityDetailPageProps = {
  loading?: boolean;
  entity: EntityRow | undefined;
  mentions: EntityMentionRow[];
  onOpenRun?: (runId: Id<"promptRuns">) => void;
  onOpenPrompts?: (entity: EntityRow) => void;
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

function generationLabel(generation: EntityRow["latestGeneration"]): string {
  if (!generation) return "Not queued";
  if (generation.status === "success") {
    const promptCount = generation.generatedPromptCount ?? 0;
    const groupCount = generation.generatedGroupCount ?? 0;
    return `${groupCount} groups, ${promptCount} prompts`;
  }
  return titleCase(generation.status);
}

function generationTone(generation: EntityRow["latestGeneration"]) {
  if (!generation) return "secondary" as const;
  if (generation.status === "success") return "default" as const;
  if (generation.status === "failed") return "destructive" as const;
  return "secondary" as const;
}

export function EntityDetailPage({
  loading = false,
  entity,
  mentions,
  onOpenRun,
  onOpenPrompts,
}: EntityDetailPageProps) {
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

  const generation = entity.latestGeneration;

  return (
    <div className="flex flex-col gap-4 py-4 md:gap-6 md:py-6">
      <div className="flex flex-col gap-4 px-4 lg:px-6">
        <section className="flex flex-col gap-4 border-b pb-4">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="flex min-w-0 items-start gap-3">
              <div className="bg-muted text-muted-foreground mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-md text-sm font-semibold uppercase">
                {entity.name.charAt(0)}
              </div>
              <div className="min-w-0">
                <h1 className="text-xl leading-tight font-semibold break-words">
                  {entity.name}
                </h1>
                <div className="text-muted-foreground mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-sm">
                  <span>{titleCase(entity.kind)}</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono text-xs">{entity.slug}</span>
                  {entity.ownedDomains.slice(0, 1).map((domain) => (
                    <a
                      key={domain}
                      href={domainHref(domain)}
                      target="_blank"
                      rel="noreferrer"
                      className="focus-visible:ring-ring inline-flex items-center gap-1 rounded-sm underline-offset-4 hover:underline focus-visible:ring-2 focus-visible:outline-none"
                    >
                      <span className="min-w-0 break-words">{domain}</span>
                      <ExternalLinkIcon
                        className="size-3.5 shrink-0"
                        aria-hidden="true"
                      />
                    </a>
                  ))}
                </div>
              </div>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Badge variant={entity.active ? "default" : "secondary"}>
                {entity.active ? "Active" : "Paused"}
              </Badge>
              {onOpenPrompts ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-10 sm:h-8"
                  onClick={() => onOpenPrompts(entity)}
                >
                  <ArrowUpRightIcon data-icon="inline-start" />
                  View prompts
                </Button>
              ) : null}
            </div>
          </div>

          <div className="grid grid-cols-2 gap-x-6 gap-y-3 sm:grid-cols-4">
            <Metric
              label="Prompt groups"
              value={String(entity.promptGroupCount)}
            />
            <Metric label="Prompts" value={String(entity.promptCount)} />
            <Metric label="Runs" value={String(entity.runCount)} />
            <Metric label="Responses" value={String(entity.responseCount)} />
            <Metric label="Mentions" value={String(entity.mentionCount)} />
            <Metric label="Citations" value={String(entity.citationCount)} />
            <Metric
              label="Visibility"
              value={formatScore(entity.averageVisibility)}
            />
            <Metric
              label="Citation quality"
              value={formatScore(entity.averageCitationQuality)}
            />
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t pt-3">
            <span className="text-muted-foreground mr-1 text-xs font-medium uppercase">
              Curation
            </span>
            <Badge
              variant={generationTone(generation)}
              className={cn(
                generation?.status === "success" &&
                  statusTone("success", "subtle")
              )}
            >
              {generationLabel(generation)}
            </Badge>
            {generation?.model ? (
              <Badge variant="outline">{generation.model}</Badge>
            ) : null}
            {entity.latestRunAt ? (
              <span className="text-muted-foreground text-xs">
                Last run {formatFreshness(entity.latestRunAt)}
              </span>
            ) : null}
            {generation?.status === "failed" && generation.error ? (
              <span className="text-muted-foreground line-clamp-1 text-xs">
                {generation.error}
              </span>
            ) : null}
          </div>

          {entity.aliases.length || entity.ownedDomains.length ? (
            <div className="flex flex-wrap items-center gap-1.5 border-t pt-3">
              <span className="text-muted-foreground mr-1 text-xs font-medium uppercase">
                Aliases &amp; domains
              </span>
              {entity.aliases.map((alias) => (
                <Badge key={`alias-${alias}`} variant="secondary">
                  {alias}
                </Badge>
              ))}
              {entity.ownedDomains.map((domain) => (
                <Badge key={`domain-${domain}`} variant="outline">
                  {domain}
                </Badge>
              ))}
            </div>
          ) : null}
        </section>

        <Card>
          <CardHeader>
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

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="min-w-0">
      <p className="text-muted-foreground text-xs font-medium uppercase">
        {label}
      </p>
      <p className="mt-1 truncate text-sm font-semibold tabular-nums">
        {value}
      </p>
    </div>
  );
}
