import { useEffect, useState, type ReactNode } from "react";
import {
  ArrowUpRight,
  Check,
  Clipboard,
  Download,
  FileText,
  RefreshCw,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Sheet,
  SheetContent,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import {
  api,
  date,
  engine,
  message,
  names,
  validLink,
  type Refresh,
  type Report,
  type Action,
  type Observation,
  type Comparison,
} from "./data";

type PanelProps = { report: Report; refresh: Refresh };
type Select = (row: Observation) => void;
function Panel({
  title,
  details,
  close,
  children,
}: {
  title: string;
  details: string;
  close: () => void;
  children: ReactNode;
}) {
  return (
    <Sheet
      open
      onOpenChange={(v) => {
        if (!v) close();
      }}
    >
      <SheetContent className="growth gap-5 overflow-y-auto p-6 data-[side=right]:w-full data-[side=right]:sm:max-w-xl">
        <div className="pr-6">
          <SheetTitle>{title}</SheetTitle>
          <SheetDescription className="mt-2">{details}</SheetDescription>
        </div>
        {children}
      </SheetContent>
    </Sheet>
  );
}
function Link({ url, children }: { url: string; children?: ReactNode }) {
  if (!validLink(url)) return null;
  return (
    <a
      className="inline-flex max-w-full items-center gap-1 text-sm wrap-anywhere underline-offset-2 hover:underline"
      target="_blank"
      rel="noopener noreferrer"
      href={url}
    >
      {children || url}
      <ArrowUpRight className="size-3 shrink-0" />
    </a>
  );
}
export function AnswerSheet({
  report,
  row,
  close,
  refresh,
}: PanelProps & { row: Observation; close: () => void }) {
  const [body, setBody] = useState(""),
    [error, setError] = useState(""),
    [saving, setSaving] = useState(false);
  const domain = report.profile.domain,
    at = report.label,
    id = row.id;
  useEffect(() => {
    if (!row.captured) return;
    let active = true;
    void api<{ answer: string }>("evidence", { domain, at, id })
      .then((data) => {
        if (active) setBody(data.answer);
      })
      .catch((e) => {
        if (active) setError(message(e));
      });
    return () => {
      active = false;
    };
  }, [id, at, domain, row.captured]);
  async function review(data?: FormData) {
    setSaving(true);
    setError("");
    try {
      const values = data
        ? (Object.fromEntries(data) as Record<string, string>)
        : null;
      await api("review", {
        domain,
        at,
        id,
        clear: !data,
        verdict: values?.verdict,
        recommended: names(values?.picks || ""),
        notes: values?.notes,
      });
      await refresh(domain, at);
    } catch (e) {
      setError(message(e));
    } finally {
      setSaving(false);
    }
  }
  return (
    <Panel
      title={
        engine(row.provider) + " · " + (row.captured ? row.verdict : row.status)
      }
      details={row.question}
      close={close}
    >
      {error && <p role="alert">{error}</p>}
      {!row.captured ? (
        <p>
          {row.hint ||
            "No response was captured. Check the provider and resume the original measurement before retrying."}
        </p>
      ) : (
        <>
          <section>
            <h2>{row.reviewed ? "Reviewed picks" : "Suggested picks"}</h2>
            <p className="mt-1 text-sm">
              {row.recommended.join(" → ") || "No clear recommendations"}
            </p>
            <p className="text-muted-foreground mt-3 text-sm">{row.evidence}</p>
          </section>
          <div
            className="bg-muted/50 max-h-80 min-h-32 shrink-0 overflow-auto rounded-lg p-4 text-sm leading-6 whitespace-pre-wrap"
            tabIndex={0}
          >
            {body || "Loading saved answer…"}
          </div>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              void review(new FormData(e.currentTarget));
            }}
          >
            <label>
              How did the answer describe {report.profile.brand}?
              <select name="verdict" defaultValue={row.verdict}>
                {[
                  "recommended",
                  "mentioned",
                  "rejected",
                  "mistaken",
                  "absent",
                  "unknown",
                ].map((v) => (
                  <option key={v} value={v}>
                    {v}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Recommended products in order
              <Input
                name="picks"
                defaultValue={row.recommended.join(", ")}
                placeholder="Comma-separated, blank for none"
              />
            </label>
            <label>
              Evidence or correction
              <Input
                name="notes"
                defaultValue={row.notes || ""}
                placeholder="Why this verdict?"
              />
            </label>
            <div className="flex items-center gap-2">
              <Button disabled={saving || !body}>
                <Check />
                Save review
              </Button>
              {row.reviewed && (
                <Button
                  variant="outline"
                  type="button"
                  disabled={saving}
                  onClick={() => void review()}
                >
                  Clear review
                </Button>
              )}
            </div>
          </form>
          <div className="space-y-2 border-t pt-4">
            <h2>Citations · {row.links.length}</h2>
            {row.links.map((link, i) => (
              <div key={i}>
                <Link url={link.url}>{link.title || link.domain}</Link>
              </div>
            ))}
          </div>
        </>
      )}
      <p className="text-muted-foreground font-mono text-xs wrap-anywhere">
        {id}
        {row.startedAt ? " · " + date(row.startedAt) : ""}
      </p>
    </Panel>
  );
}

export function ActionSheet({
  report,
  action,
  select,
  close,
}: {
  report: Report;
  action: Action;
  select: Select;
  close: () => void;
}) {
  const [draft, setDraft] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState(""),
    [copied, setCopied] = useState(false);
  async function generate(write = false) {
    if (
      write &&
      !window.confirm(
        "Send this fix, profile and selected evidence to the configured local AI bridge for a private draft?"
      )
    )
      return;
    setBusy(true);
    setError("");
    setCopied(false);
    try {
      const result = await api<{ drafts: { markdown: string }[] }>("fixes", {
        domain: report.profile.domain,
        at: report.label,
        rank: action.rank,
        draft: true,
        write,
        confirm: write,
      });
      setDraft(result.drafts[0].markdown);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <Panel title={action.title} details={action.question} close={close}>
      <p className="text-sm leading-6">{action.fix}</p>
      {action.runIds.length > 0 && (
        <div>
          <h2>Answer evidence</h2>
          {report.rows
            .filter((r) => r.id && action.runIds.includes(r.id))
            .map((r) => (
              <button
                type="button"
                key={r.id}
                onClick={() => select(r)}
                className="growth-row mt-2 block w-full !px-0"
              >
                <span className="block text-xs font-medium">
                  {engine(r.provider)} · {r.recommended.join(", ") || r.verdict}
                </span>
                <span className="text-muted-foreground mt-2 line-clamp-4 text-sm">
                  {r.recommendationEvidence[0]?.evidence ||
                    r.evidence ||
                    "Open answer"}
                </span>
              </button>
            ))}
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button disabled={busy} onClick={() => void generate()}>
          <FileText />
          Draft offline
        </Button>
        <Button
          disabled={busy}
          variant="outline"
          onClick={() => void generate(true)}
        >
          Draft with AI
        </Button>
      </div>
      {busy && <p role="status">Preparing draft…</p>}
      {error && <p role="alert">{error}</p>}
      {draft && (
        <div className="space-y-2">
          <textarea
            className="w-full font-mono text-xs leading-5"
            rows={14}
            aria-label="Private draft"
            value={draft}
            onChange={(e) => {
              setDraft(e.target.value);
              setCopied(false);
            }}
          />
          <div className="flex gap-2">
            <Button
              variant="outline"
              onClick={() =>
                void navigator.clipboard
                  .writeText(draft)
                  .then(() => setCopied(true))
                  .catch((e) => setError(message(e)))
              }
            >
              <Clipboard />
              {copied ? "Copied" : "Copy"}
            </Button>
            <Button asChild variant="outline">
              <a
                download={"fix-" + action.rank + ".md"}
                href={
                  "data:text/markdown;charset=utf-8," +
                  encodeURIComponent(draft)
                }
              >
                <Download />
                Download
              </a>
            </Button>
          </div>
          <p className="text-muted-foreground text-xs">
            Review all claims. Download to keep edits before closing.
          </p>
        </div>
      )}
      {action.sources.length > 0 && (
        <div className="space-y-2">
          <h2>Sources to inspect</h2>
          {action.sources.map((u) => (
            <div key={u}>
              <Link url={u} />
            </div>
          ))}
        </div>
      )}
    </Panel>
  );
}

export function Website({ report, refresh }: PanelProps) {
  const {
    site,
    profile: { domain },
  } = report;
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  async function scan() {
    setBusy(true);
    setError("");
    try {
      await api("scan", { domain });
      await refresh(domain, report.label);
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      <div className="growth-panel flex flex-wrap items-center justify-between gap-4 p-5">
        <div>
          <h2>
            {site
              ? site.findings.length +
                " findings across " +
                site.pages.length +
                " pages"
              : "Check your website"}
          </h2>
          <p className="text-muted-foreground mt-1 text-sm">
            {site
              ? date(site.scannedAt) + " · Most recent website scan"
              : "Checks public HTML, crawler access, schema and indexing."}
          </p>
        </div>
        <Button disabled={busy} onClick={() => void scan()}>
          <RefreshCw className={busy ? "animate-spin" : ""} />
          {busy ? "Scanning…" : "Scan website"}
        </Button>
      </div>
      {error && <p role="alert">{error}</p>}
      {site && (
        <>
          {site.findings.map((f, i) => (
            <article className="growth-panel space-y-2 p-5" key={i}>
              <h2>
                {f.title} · {f.priority}
              </h2>
              <p>{f.detail}</p>
              <p>{f.fix}</p>
              <Link url={f.url} />
            </article>
          ))}
          <section className="growth-panel">
            <h2 className="p-5">Crawled pages</h2>
            {site.pages.map((p, i) => (
              <div
                key={i}
                className="growth-row grid-cols-[3rem_minmax(0,1fr)] sm:grid-cols-[3rem_minmax(0,1fr)_6rem]"
              >
                <span data-tone={p.status === 200 ? "good" : "warn"}>
                  {p.status || "Error"}
                </span>
                <div>
                  <Link url={p.url}>{p.title || p.url}</Link>
                  <p className="text-muted-foreground mt-1 text-xs">
                    {p.error ||
                      [
                        p.noindex ? "Noindex" : "",
                        p.canonical ? "Canonical present" : "No canonical",
                        ...(p.schemaTypes || []),
                      ]
                        .filter(Boolean)
                        .join(" · ")}
                  </p>
                </div>
                <span className="col-start-2 text-xs sm:col-start-auto">
                  {p.wordCount ?? "–"} words
                </span>
              </div>
            ))}
          </section>
          <section className="growth-panel space-y-2 p-5">
            <h2>Crawler access</h2>
            {site.robots.map((r, i) => (
              <p key={i}>
                <Link url={r.url} /> ·{" "}
                {r.usable
                  ? r.blocked.length
                    ? "Blocked " + r.blocked.join(", ")
                    : "No tested crawler blocked"
                  : "Unverified"}
              </p>
            ))}
            <p>Sitemap · {site.sitemap.locations.length} sampled locations</p>
            <p>
              Documentation links · {site.links.docs.length} · Pricing links ·{" "}
              {site.links.pricing.length}
            </p>
          </section>
        </>
      )}
    </div>
  );
}

export function Competitors({
  report,
  select,
}: {
  report: Report;
  select: Select;
}) {
  return (
    <div className="growth-panel">
      <div className="p-5">
        <h2>Recommendation share</h2>
        <p className="text-muted-foreground mt-1 text-sm">
          Share of detected picks in discovery answers. Verify automatic picks
          before comparing products.
        </p>
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead>
            <tr>
              {[
                "Product",
                "Mentioned",
                "Picked",
                "First",
                "Share",
                "Evidence",
              ].map((t) => (
                <th key={t}>{t}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {report.competitors.map((c) => (
              <tr key={c.name}>
                <td className="font-medium">
                  {c.name}
                  {!c.tracked && (
                    <div className="text-muted-foreground text-xs">
                      Discovered
                    </div>
                  )}
                </td>
                <td>{c.mentions}</td>
                <td>{c.recommended}</td>
                <td>{c.firstChoice}</td>
                <td>
                  {c.shareOfVoice === null
                    ? "–"
                    : (100 * c.shareOfVoice).toFixed(1) + "%"}
                </td>
                <td>
                  {report.rows
                    .filter((r) => r.id && c.runIds.includes(r.id))
                    .map((r, i) => (
                      <Button
                        variant="link"
                        key={r.id}
                        size="sm"
                        onClick={() => select(r)}
                      >
                        {engine(r.provider)} · {i + 1}
                      </Button>
                    ))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!report.competitors.length && (
        <p className="p-5">No competitor recommendations yet.</p>
      )}
    </div>
  );
}

export function Experiments({ report, refresh }: PanelProps) {
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [comparison, setComparison] = useState(report.comparison);
  const domain = report.profile.domain,
    at = report.label;
  const index = report.history.findIndex((h) => h.label === at);
  const prompts = Array.from(
    new Map(
      report.rows
        .filter((r) => !r.branded && r.captured)
        .map((r) => [r.promptId, r.question])
    )
  );
  async function compare(since: string) {
    setError("");
    setBusy(true);
    try {
      setComparison(await api<Comparison>("compare", { domain, at, since }));
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="space-y-4">
      {error && <p role="alert">{error}</p>}
      {comparison ? (
        <div className="growth-panel space-y-4 p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2>
              {comparison.pairs} matched answers{" "}
              {comparison.provisional ? "· Provisional" : ""}
            </h2>
            <select
              disabled={busy}
              className="max-w-60"
              aria-label="Compare against"
              value={comparison.before}
              onChange={(e) => void compare(e.target.value)}
            >
              {report.history.slice(index + 1).map((h) => (
                <option key={h.label}>{h.label}</option>
              ))}
            </select>
          </div>
          {comparison.pairs > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr>
                    <th>Metric</th>
                    <th>Before</th>
                    <th>After</th>
                    <th>Change</th>
                  </tr>
                </thead>
                <tbody>
                  {(
                    [
                      "recommended",
                      "firstChoice",
                      "mentioned",
                      "cited",
                    ] as const
                  ).map((key) => (
                    <tr key={key}>
                      <td>{key === "firstChoice" ? "First choice" : key}</td>
                      <td>{comparison[key].from}</td>
                      <td>{comparison[key].to}</td>
                      <td>{comparison[key].points} pp</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-muted-foreground">{comparison.limitation}</p>
          {comparison.control.pairs > 0 && (
            <p>
              Recommendation change · Control{" "}
              {comparison.control.recommended.points} pp · Treatment{" "}
              {comparison.treatment.recommended.points ?? "–"} pp
            </p>
          )}
          {comparison.matches
            .filter((m) => m.from !== m.to)
            .map((m) => (
              <div className="border-t pt-3" key={m.after}>
                {m.question}
                <p className="text-muted-foreground">
                  {engine(m.provider)} · {m.from} → {m.to}
                </p>
              </div>
            ))}
        </div>
      ) : (
        <p className="growth-panel p-5">
          Save two measurements with the same questions and providers to compare
          them.
        </p>
      )}
      {at && (
        <form
          className="growth-panel space-y-4 p-5"
          onSubmit={(event) => {
            event.preventDefault();
            const form = event.currentTarget,
              data = new FormData(form);
            setBusy(true);
            setError("");
            void api("experiment", {
              domain,
              at,
              change: data.get("change"),
              url: data.get("url") || undefined,
              control: data.getAll("control"),
            })
              .then(() => refresh(domain, at))
              .then(() => form.reset())
              .catch((e) => setError(message(e)))
              .finally(() => setBusy(false));
          }}
        >
          <h2>Record a change against {at}</h2>
          <label>
            What changed?
            <Input
              required
              name="change"
              placeholder="Published a comparison with test results"
            />
          </label>
          <label>
            Page URL
            <Input
              name="url"
              type="url"
              placeholder={"https://" + domain + "/"}
            />
          </label>
          <details>
            <summary className="cursor-pointer">
              Select unaffected questions as controls
            </summary>
            {prompts.map(([id, text]) => (
              <label key={id} className="mt-2 flex items-start gap-2">
                <input type="checkbox" name="control" value={id} />
                {text}
              </label>
            ))}
          </details>
          <Button disabled={busy}>Record change</Button>
        </form>
      )}
      {report.experiments.map((event, i) => (
        <div key={i} className="growth-panel space-y-2 p-5">
          <p className="text-muted-foreground text-xs">
            {date(event.recordedAt)} · {event.baseline}
          </p>
          <h2>{event.change}</h2>
          {event.url && <Link url={event.url} />}
        </div>
      ))}
    </div>
  );
}
