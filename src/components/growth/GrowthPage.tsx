import { useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  ArrowUpRight,
  ChartNoAxesCombined,
  Check,
  ChevronRight,
  Globe2,
  Download,
  LoaderCircle,
  Plus,
  RefreshCw,
  Search,
} from "lucide-react";
import { OpenPeecMark } from "@/components/layout/OpenPeecMark";
import { ModeToggle } from "@/components/ModeToggle";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import {
  api,
  date,
  engine,
  message,
  names,
  type Catalog,
  type Observation,
  type Report,
  type Action,
  type Refresh,
} from "./data";
import {
  AnswerSheet,
  ActionSheet,
  Website,
  Competitors,
  Experiments,
} from "./Results";
import { PlanEditor } from "./PlanEditor";
import "./growth.css";

function Setup({
  snapshots,
  onCreate,
}: {
  snapshots: string[];
  onCreate: Refresh;
}) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="space-y-4"
      onSubmit={(event) => {
        event.preventDefault();
        const input = Object.fromEntries(
          new FormData(event.currentTarget)
        ) as Record<string, string>;
        setBusy(true);
        setError("");
        const { domain, snapshot, scan, competitors, ...rest } = input;
        const profile = {
          ...Object.fromEntries(
            Object.entries(rest).filter(([, v]) => v.trim())
          ),
          competitors: names(competitors),
        };
        void api<Report>("audit", {
          domain,
          profile,
          snapshot: snapshot || undefined,
          scan: !!scan,
          offline: !scan,
        })
          .then((r) => onCreate(r.profile.domain, r.label))
          .catch((e) => setError(message(e)))
          .finally(() => setBusy(false));
      }}
    >
      <div className="grid gap-3 sm:grid-cols-2">
        <label>
          Product name
          <Input required name="brand" placeholder="Acme" />
        </label>
        <label>
          Website
          <Input required name="domain" placeholder="acme.com" />
        </label>
        <label>
          Category
          <Input name="category" placeholder="Product demo video" />
        </label>
        <label>
          Buyer
          <Input name="buyer" placeholder="a solo founder" />
        </label>
        <label className="sm:col-span-2">
          What does the buyer want to do?
          <Input name="task" placeholder="record a product walkthrough" />
        </label>
        <label className="sm:col-span-2">
          What makes it difficult?
          <Input
            name="constraint"
            placeholder="I need to update the video every week"
          />
        </label>
        <label className="sm:col-span-2">
          Competitors
          <Input name="competitors" placeholder="Separate names with commas" />
        </label>
        {snapshots.length > 0 && (
          <label className="sm:col-span-2">
            Saved answers
            <select name="snapshot">
              <option value="">Start without a snapshot</option>
              {snapshots.map((s) => (
                <option key={s}>{s}</option>
              ))}
            </select>
          </label>
        )}
      </div>
      <label className="flex items-center gap-2">
        <input name="scan" type="checkbox" defaultChecked />
        Check up to six public pages
      </label>
      {error && <p role="alert">{error}</p>}
      <Button disabled={busy} type="submit" className="w-full">
        {busy ? (
          <>
            <LoaderCircle className="animate-spin" />
            Creating audit…
          </>
        ) : (
          <>
            Create audit
            <ArrowRight />
          </>
        )}
      </Button>
      <p className="text-muted-foreground text-xs">
        Questions stay local until you confirm a provider run.
      </p>
    </form>
  );
}

function Answers({
  report,
  select,
}: {
  report: Report;
  select: (row: Observation) => void;
}) {
  const [query, setQuery] = useState(""),
    [filter, setFilter] = useState("");
  const rows = report.rows.filter(
    (r) =>
      (!filter ||
        (filter === "review"
          ? r.captured && !r.reviewed
          : filter === "blocked"
            ? !r.captured
            : filter === "brand"
              ? r.branded
              : !r.branded)) &&
      [r.question, r.provider, engine(r.provider), ...r.recommended, r.verdict]
        .join(" ")
        .toLowerCase()
        .includes(query.toLowerCase())
  );
  return (
    <div className="growth-panel">
      <div className="flex flex-wrap items-center justify-between gap-3 p-4">
        <div className="relative min-w-48 flex-1 sm:max-w-sm">
          <Search className="text-muted-foreground absolute top-2 left-2.5 size-4" />
          <Input
            className="pl-8"
            aria-label="Search answers"
            placeholder="Find a question, provider or recommendation"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <select
          aria-label="Filter answers"
          className="max-w-48"
          value={filter}
          onChange={(e) => setFilter(e.target.value)}
        >
          <option value="">All answers</option>
          <option value="review">Needs review</option>
          <option value="brand">Branded</option>
          <option value="discovery">Discovery</option>
          <option value="blocked">Missing or blocked</option>
        </select>
      </div>
      {rows.map((r, i) => (
        <button
          type="button"
          className="growth-row grid-cols-[1fr_auto] sm:grid-cols-[8rem_1fr_7rem_1.25rem]"
          key={r.id || i}
          onClick={() => select(r)}
        >
          <span className="text-muted-foreground text-xs">
            {engine(r.provider)}
          </span>
          <span className="col-span-2 row-start-2 text-sm sm:col-span-1 sm:row-start-auto">
            {r.question}
            {r.recommended.length > 0 && (
              <span className="text-muted-foreground mt-1 block text-xs">
                {r.recommended.join(" · ")}
              </span>
            )}
          </span>
          <span
            className="inline-flex items-center gap-1 text-xs capitalize"
            data-tone={
              !r.captured || r.verdict === "mistaken"
                ? "warn"
                : r.position
                  ? "good"
                  : ""
            }
          >
            {r.reviewed && <Check className="size-3" />}
            {r.captured
              ? r.verdict
              : r.status === "success"
                ? "Unavailable"
                : r.status}
          </span>
          <ChevronRight className="text-muted-foreground hidden size-4 sm:inline" />
        </button>
      ))}
      {!rows.length && <p className="p-6">No matching answers.</p>}
    </div>
  );
}

function Overview({
  report,
  openAction,
  navigate,
}: {
  report: Report;
  openAction: (a: Action) => void;
  navigate: (t: string) => void;
}) {
  const s = report.summary;
  const top = report.competitors.filter((c) => c.recommended).slice(0, 5);
  return (
    <div className="space-y-5">
      {s && (
        <div className="growth-panel grid grid-cols-2 md:grid-cols-4">
          {(
            [
              ["Recommended", s.recommended, s.discovery],
              ["First choice", s.firstChoice, s.discovery],
              ["Brand mentioned", s.mentioned, s.discovery],
              ["Website cited", s.cited, s.discovery],
            ] as const
          ).map(([name, value, total], i) => (
            <div key={name} className="p-5 md:border-l md:first:border-0">
              <span className="text-muted-foreground text-xs font-medium">
                {name}
              </span>
              <div className="mt-1 flex items-baseline gap-2 tabular-nums">
                <span className="text-3xl font-semibold tracking-tight">
                  {total ? value : "–"}
                </span>
                <span className="text-muted-foreground text-sm">/ {total}</span>
              </div>
              <div className="mt-4 flex gap-1" aria-hidden>
                {Array.from({ length: Math.min(total, 20) }, (_, j) => (
                  <i
                    key={j}
                    className={
                      "h-1.5 flex-1 rounded-sm " +
                      (j < Math.round((value / total) * Math.min(total, 20))
                        ? "bg-blue-500"
                        : "bg-muted")
                    }
                  />
                ))}
              </div>
              <span className="text-muted-foreground mt-2 block text-xs">
                {i === 3
                  ? "Discovery answers with a link"
                  : "Discovery answers"}
              </span>
            </div>
          ))}
        </div>
      )}
      {!s && (
        <div className="growth-panel flex flex-wrap items-center justify-between gap-3 p-6">
          <div>
            <h2>Start your first measurement</h2>
            <p className="text-muted-foreground mt-1 text-sm">
              Review the questions and choose which providers to ask.
            </p>
          </div>
          <Button onClick={() => navigate("plan")}>
            Review questions <ArrowRight />
          </Button>
        </div>
      )}
      <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(18rem,1fr)]">
        <div className="growth-panel">
          <div className="flex items-center justify-between gap-2 p-5">
            <h2>Priority fixes</h2>
            <span className="text-muted-foreground text-xs">
              Ranked by intent and coverage
            </span>
          </div>
          {report.actions.map((a) => (
            <button
              type="button"
              key={a.rank}
              className="growth-row grid-cols-[1.4rem_1fr_1rem] !items-start !py-5"
              onClick={() => openAction(a)}
            >
              <span className="text-muted-foreground font-mono text-xs leading-5">
                {String(a.rank).padStart(2, "0")}
              </span>
              <span className="space-y-1.5">
                <strong className="block text-sm font-semibold">
                  {a.title}
                </strong>
                <span className="text-muted-foreground line-clamp-2 text-sm leading-5">
                  {a.question}
                </span>
                <span className="block text-xs font-medium">
                  {a.kind === "site"
                    ? "Website"
                    : a.providers.map(engine).join(" · ")}
                  {a.rivals.length > 0 && (
                    <span className="text-muted-foreground">
                      {" "}
                      · {a.rivals.slice(0, 3).join(", ")}
                    </span>
                  )}
                </span>
              </span>
              <ChevronRight className="text-muted-foreground mt-0.5 size-4" />
            </button>
          ))}
          {!report.actions.length && (
            <p className="text-muted-foreground border-t p-5 text-sm">
              No fixes identified from the available evidence.
            </p>
          )}
        </div>
        <div className="space-y-5">
          {s && (
            <>
              <section className="growth-panel space-y-4 p-5">
                <div className="flex items-center justify-between">
                  <h2>Who gets picked</h2>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    aria-label="See all competitors"
                    onClick={() => navigate("competitors")}
                  >
                    <ArrowUpRight />
                  </Button>
                </div>
                {top.map((c) => (
                  <div key={c.name}>
                    <div className="mb-1.5 flex justify-between text-sm">
                      <span>{c.name}</span>
                      <span className="tabular-nums">
                        {c.recommended} / {s.discovery}
                      </span>
                    </div>
                    <div className="bg-muted h-1.5 overflow-hidden rounded-sm">
                      <div
                        className="h-full bg-blue-500"
                        style={{
                          width: (100 * c.recommended) / s.discovery + "%",
                        }}
                      />
                    </div>
                  </div>
                ))}
                <p className="text-muted-foreground text-xs">
                  {s.reviewed} of {s.discovery} discovery answers reviewed.{" "}
                  {s.reviewed < s.discovery
                    ? "Automatic picks are provisional."
                    : ""}
                </p>
              </section>
              <section className="growth-panel space-y-3 p-5">
                <h2>Provider coverage</h2>
                {Object.entries(report.byProvider).map(([p, x]) => (
                  <div className="flex justify-between gap-2 text-sm" key={p}>
                    <span>{engine(p)}</span>
                    <span data-tone={x.answers === x.total ? "good" : "warn"}>
                      {x.answers}/{x.total} answered
                    </span>
                  </div>
                ))}
                <p className="text-muted-foreground border-t pt-3 text-xs leading-5">
                  {s.citations} links · {s.ownedCitations} owned · {s.blocked}{" "}
                  blocked
                  <br />
                  {s.mistaken} of {s.branded} branded answers confused the
                  product
                </p>
                <Button
                  variant="outline"
                  className="w-full"
                  onClick={() => navigate("answers")}
                >
                  Inspect answers
                  <ArrowRight />
                </Button>
              </section>
            </>
          )}
          <button
            type="button"
            onClick={() => navigate("website")}
            className="growth-panel flex w-full items-center gap-3 p-5 text-left"
          >
            <Globe2 className="size-5" />
            <span className="flex-1 text-sm font-medium">
              Website checks
              <span className="text-muted-foreground mt-1 block text-xs">
                {report.site
                  ? report.site.pages.length +
                    " pages · " +
                    report.site.findings.length +
                    " findings"
                  : "No scan yet"}
              </span>
            </span>
            <ChevronRight className="size-4" />
          </button>
        </div>
      </div>
    </div>
  );
}

export default function GrowthPage() {
  const [catalog, setCatalog] = useState<Catalog>(),
    [report, setReport] = useState<Report>(),
    [tab, setTab] = useState("overview"),
    [add, setAdd] = useState(false);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const [answer, setAnswer] = useState<Observation>(),
    [action, setAction] = useState<Action>();
  const request = useRef(0);
  const refresh: Refresh = async (domain, at) => {
    const seq = ++request.current;
    setBusy(true);
    setError("");
    try {
      const list = await api<Catalog>("campaigns");
      const selected = domain || list.products[0];
      const data = selected
        ? await api<Report>("workspace", { domain: selected, at })
        : undefined;
      if (seq !== request.current) return;
      setCatalog(list);
      setReport(data);
      setAction(undefined);
      setAnswer(undefined);
      setAdd(false);
    } catch (e) {
      if (seq === request.current) setError(message(e));
      throw e;
    } finally {
      if (seq === request.current) setBusy(false);
    }
  };
  useEffect(() => {
    void refresh("").catch(() => undefined);
  }, []);
  const domain = report?.profile.domain || "";
  async function download() {
    try {
      const { text } = await api<{ text: string }>("brief", {
        domain,
        at: report?.label,
      });
      const url = URL.createObjectURL(
        new Blob([text], { type: "text/plain;charset=utf-8" })
      );
      const link = document.createElement("a");
      link.href = url;
      link.download = domain + "-audit.txt";
      link.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      setError(message(e));
    }
  }
  function load(d: string, at?: string) {
    setTab("overview");
    void refresh(d, at).catch(() => undefined);
  }
  const setup = (
    <Setup
      snapshots={catalog?.snapshots || []}
      onCreate={async (d, l) => {
        await refresh(d, l);
        setTab("overview");
      }}
    />
  );
  return (
    <div className="growth bg-background text-foreground min-h-svh text-sm">
      <header className="bg-card border-b">
        <div className="mx-auto flex min-h-14 max-w-[1320px] flex-wrap items-center gap-3 px-4 py-2 lg:px-7">
          <a
            href="?page=overview"
            className="flex items-center gap-2 font-semibold"
            aria-label="OpenPeec dashboard"
          >
            <OpenPeecMark className="size-6" />
            <span className="hidden sm:inline">OpenPeec</span>
          </a>
          <span className="text-muted-foreground">/</span>
          <span className="flex items-center gap-2 font-medium">
            <ChartNoAxesCombined className="size-4" />
            Growth
          </span>
          <div className="ml-auto flex items-center gap-3">
            {busy && <LoaderCircle className="size-4 animate-spin" />}
            <ModeToggle className="text-xs max-sm:[&>span]:hidden [&>svg]:size-4" />
            {report && (
              <Button variant="outline" onClick={() => setAdd(true)}>
                <Plus />
                Product
              </Button>
            )}
          </div>
        </div>
      </header>
      <main className="mx-auto max-w-[1320px] px-4 py-7 lg:px-7">
        {error && (
          <p role="alert" className="mb-4">
            {error}{" "}
            <button className="underline" onClick={() => load(domain)}>
              Retry
            </button>
          </p>
        )}
        {!catalog && busy && <p role="status">Opening workspace…</p>}
        {catalog && !report && (
          <section className="growth-panel mx-auto mt-8 max-w-xl p-7">
            <h1 className="mb-6 text-2xl font-semibold tracking-tight">
              Audit a product
            </h1>
            {setup}
          </section>
        )}
        {report && (
          <>
            <div className="mb-6 flex flex-wrap items-center justify-between gap-4">
              <div>
                <h1 className="text-3xl font-semibold tracking-tight">
                  {report.profile.brand}
                </h1>
                <div className="text-muted-foreground mt-1.5 flex items-center gap-2 text-xs">
                  {catalog && catalog.products.length > 1 ? (
                    <select
                      aria-label="Product"
                      value={domain}
                      onChange={(e) => load(e.target.value)}
                    >
                      {catalog.products.map((d) => (
                        <option key={d}>{d}</option>
                      ))}
                    </select>
                  ) : (
                    domain
                  )}
                  {report.summary && (
                    <span>
                      · {report.summary.answers} of {report.summary.total}{" "}
                      answers
                    </span>
                  )}
                </div>
              </div>
              <div className="flex max-w-full items-center gap-2">
                {report.history.length > 0 && (
                  <select
                    aria-label="Measurement"
                    className="sm:!w-72"
                    value={report.label}
                    onChange={(e) => load(domain, e.target.value)}
                  >
                    {report.history.map((h) => (
                      <option key={h.label} value={h.label}>
                        {date(h.measuredAt)} · {h.label}
                      </option>
                    ))}
                  </select>
                )}
                <Button
                  variant="outline"
                  aria-label="Reload workspace"
                  onClick={() => load(domain, report.label)}
                >
                  <RefreshCw />
                </Button>
                <Button
                  variant="outline"
                  aria-label="Download audit"
                  title="Download audit"
                  onClick={() => void download()}
                >
                  <Download />
                </Button>
                <Button
                  className="max-sm:hidden"
                  onClick={() => setTab("plan")}
                >
                  Plan a run
                  <ArrowRight />
                </Button>
              </div>
            </div>
            <Tabs
              value={tab}
              onValueChange={setTab}
              className="min-w-0 flex-col gap-5"
            >
              <div className="overflow-x-auto border-b">
                <TabsList variant="line" className="h-10 gap-5">
                  {Object.entries({
                    overview: "Overview",
                    answers: "Answers",
                    competitors: "Competitors",
                    website: "Website",
                    experiments: "Experiments",
                    plan: "Run plan",
                  }).map(([key, title]) => (
                    <TabsTrigger
                      className="data-[state=active]:border-b-foreground data-[state=active]:text-foreground flex-none rounded-none px-0.5 data-[state=active]:border-b-2"
                      key={key}
                      value={key}
                    >
                      {title}
                    </TabsTrigger>
                  ))}
                </TabsList>
              </div>
              <TabsContent value="overview">
                <Overview
                  report={report}
                  openAction={setAction}
                  navigate={setTab}
                />
              </TabsContent>
              <TabsContent value="answers">
                <Answers report={report} select={setAnswer} />
              </TabsContent>
              <TabsContent value="competitors">
                <Competitors report={report} select={setAnswer} />
              </TabsContent>
              <TabsContent value="website">
                <Website report={report} refresh={refresh} />
              </TabsContent>
              <TabsContent value="experiments">
                <Experiments report={report} refresh={refresh} />
              </TabsContent>
              <TabsContent value="plan">
                <PlanEditor
                  key={domain}
                  report={report}
                  refresh={refresh}
                  snapshots={catalog?.snapshots || []}
                />
              </TabsContent>
            </Tabs>
            {answer && (
              <AnswerSheet
                report={report}
                row={answer}
                refresh={refresh}
                close={() => setAnswer(undefined)}
              />
            )}
            {action && (
              <ActionSheet
                action={action}
                report={report}
                select={(r) => {
                  setAction(undefined);
                  setAnswer(r);
                }}
                close={() => setAction(undefined)}
              />
            )}
          </>
        )}
      </main>
      <Dialog open={add} onOpenChange={setAdd}>
        <DialogContent className="growth max-h-[90svh] overflow-y-auto">
          <DialogTitle>Add product</DialogTitle>
          <DialogDescription>Start a new private audit.</DialogDescription>
          {setup}
        </DialogContent>
      </Dialog>
    </div>
  );
}
