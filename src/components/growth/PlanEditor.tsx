import { useState } from "react";
import { CalendarClock, Plus, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  api,
  date,
  engine,
  message,
  names,
  type Question,
  type Plan,
  type Report,
  type Refresh,
} from "./data";

export function PlanEditor({
  report,
  refresh,
  snapshots,
}: {
  report: Report;
  refresh: Refresh;
  snapshots: string[];
}) {
  const { profile, history, schedule, collection } = report;
  const { domain } = profile;
  const [questions, setQuestions] = useState(profile.questions);
  const [includeBranded, setIncludeBranded] = useState(false);
  const [providers, setProviders] = useState(["openai", "google-ai-mode"]);
  const [preview, setPreview] = useState<Plan>();
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [note, setNote] = useState("");
  const [dirty, setDirty] = useState(false),
    [retry, setRetry] = useState(false);
  const [key, setKey] = useState(() => generateKey());
  const previous = history.find((h) => h.label === report.label);
  const available = snapshots.filter(
    (s) => !history.some((h) => h.label === s)
  );
  const total = providers.length * questions.length;
  const [manual, setManual] = useState("chatgpt");
  async function downloadPack() {
    const data = await api("paste-pack", { domain, provider: manual });
    const link = document.createElement("a");
    link.download = domain + "-" + manual + ".json";
    link.href = URL.createObjectURL(
      new Blob([JSON.stringify(data, null, 2)], { type: "application/json" })
    );
    link.click();
    URL.revokeObjectURL(link.href);
  }
  async function uploadPack(file: File) {
    if (file.size > 3900000)
      throw new Error("Choose a completed JSON file smaller than 3.9 MB.");
    const parsed: unknown = JSON.parse(await file.text());
    const data = await api<Report>("import-answers", {
      domain,
      key: "manual-" + crypto.randomUUID().slice(0, 12),
      file: parsed,
    });
    await refresh(domain, data.label);
    const count = data.summary?.answers ?? 0;
    setNote(`Saved ${count} manual answer${count === 1 ? "" : "s"}.`);
  }
  function generateKey() {
    return "check-" + crypto.randomUUID().slice(0, 12);
  }
  function update(next: Question[]) {
    setQuestions(next);
    setDirty(true);
    setPreview(undefined);
  }
  async function run(fn: () => Promise<void>) {
    setBusy(true);
    setError("");
    setNote("");
    try {
      await fn();
    } catch (e) {
      setError(message(e));
    } finally {
      setBusy(false);
    }
  }
  async function measure(action: "preview" | "submit" | "resume") {
    const resume = action === "resume";
    const result = await api<Plan>(
      "measure",
      resume
        ? { domain, key: report.label, resume: true }
        : {
            domain,
            key: action === "submit" ? key : undefined,
            providers,
            dryRun: action === "preview",
            confirm: action === "submit",
            selection: action === "submit" ? preview?.selection : undefined,
            retryOf: retry ? report.label : undefined,
          }
    );
    setPreview(result);
    if (result.label) {
      await refresh(domain, result.label);
      setRetry(false);
      setKey(generateKey());
      setNote("Saved " + result.label + " · " + result.status);
    }
  }
  async function scheduleWeekly(stop = false) {
    if (
      !stop &&
      !window.confirm(
        "Send these " +
          total +
          " requests every seven days while the scheduling worker is running?"
      )
    )
      return;
    const result = await api<Plan & { active: boolean }>("monitor", {
      domain,
      weekly: !stop,
      selection: preview?.selection,
      confirm: !stop,
      providers,
      stop,
    });
    if (!stop && !result.active) {
      setPreview(result);
      return;
    }
    await refresh(domain, report.label);
    setNote(
      stop
        ? "Weekly checks stopped."
        : "Weekly checks enabled. Keep pnpm dev:agent running."
    );
  }
  return (
    <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1.8fr)_minmax(19rem,1fr)]">
      <form
        className="growth-panel space-y-4 p-5"
        onChange={() => {
          setDirty(true);
          setPreview(undefined);
        }}
        onSubmit={(event) => {
          event.preventDefault();
          const regenerate =
            (event.nativeEvent as SubmitEvent).submitter?.getAttribute(
              "name"
            ) === "regenerate";
          const entries = Object.fromEntries(
            new FormData(event.currentTarget)
          ) as Record<string, string>;
          const competitors = names(entries.competitors).map(
            (n) => profile.competitors.find((c) => c.name === n) || n
          );
          void run(async () => {
            const result = await api<typeof profile>(
              regenerate ? "landscape" : "plan",
              {
                domain,
                profile: {
                  ...entries,
                  competitors,
                  includeBranded: regenerate && includeBranded,
                  questions: regenerate ? undefined : questions,
                },
                regenerate,
              }
            );
            setQuestions(result.questions);
            if (regenerate) {
              setDirty(true);
              setPreview(undefined);
              setNote(
                "Review your draft questions, then save the plan to use them."
              );
              return;
            }
            setDirty(false);
            setPreview(undefined);
            setNote("Saved " + result.questions.length + " questions.");
            await refresh(domain, report.label);
          });
        }}
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2>Buyer questions · {questions.length}</h2>
          <Button disabled={busy} type="submit">
            Save plan
          </Button>
        </div>
        <p className="text-muted-foreground text-sm">
          What would someone ask before they know your product exists? Start
          with a task and one real constraint. Leave product names out of
          discovery questions.
        </p>
        <div className="grid gap-3 sm:grid-cols-2">
          <label>
            Product category
            <Input
              name="category"
              defaultValue={profile.category}
              placeholder="Product demo video"
            />
          </label>
          <label>
            Target buyer
            <Input
              name="buyer"
              defaultValue={profile.buyer}
              placeholder="a solo founder"
            />
          </label>
          <label className="sm:col-span-2">
            What does the buyer want to do?
            <Input
              name="task"
              defaultValue={profile.task}
              placeholder="record a product walkthrough"
            />
          </label>
          <label className="sm:col-span-2">
            What makes it difficult?
            <Input
              name="constraint"
              defaultValue={profile.constraint}
              placeholder="I have to update the video every week"
            />
          </label>
          <label>
            Competitors
            <Input
              name="competitors"
              defaultValue={profile.competitors.map((c) => c.name).join(", ")}
            />
          </label>
          <label>
            Market
            <Input name="market" defaultValue={profile.market} />
          </label>
          <label className="sm:col-span-2">
            Verified product description
            <textarea
              name="description"
              rows={2}
              defaultValue={profile.description}
              placeholder="Only include claims you can substantiate."
            />
          </label>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeBranded}
            onChange={(e) => setIncludeBranded(e.target.checked)}
          />
          Add five branded checks to the next draft
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-4">
          <span className="text-muted-foreground text-xs">
            {questions.filter((q) => !q.branded).length} discovery ·{" "}
            {questions.filter((q) => q.branded).length} branded
          </span>
          {report.label && (
            <Button
              type="button"
              variant="outline"
              disabled={busy || dirty}
              onClick={() =>
                void run(async () => {
                  if (
                    !window.confirm(
                      "Replace the plan with the complete questions from this measurement?"
                    )
                  )
                    return;
                  const result = await api<typeof profile>("plan", {
                    domain,
                    from: report.label,
                  });
                  setQuestions(result.questions);
                  setPreview(undefined);
                  await refresh(domain, report.label);
                  setNote(
                    "Loaded " +
                      result.questions.length +
                      " questions for a matched follow-up."
                  );
                })
              }
            >
              Reuse measured questions
            </Button>
          )}
          <Button
            variant="outline"
            type="submit"
            name="regenerate"
            disabled={busy}
            onClick={(e) => {
              if (
                questions.length &&
                !window.confirm(
                  "Replace these questions with a new set based on this profile? Saved measurements stay intact."
                )
              )
                e.preventDefault();
            }}
          >
            Draft landscape
          </Button>
        </div>
        {dirty && (
          <p role="status" className="text-sm">
            Unsaved changes. Save the plan before collecting answers.
          </p>
        )}
        {questions.map((q, i) => (
          <div key={i} className="space-y-2 border-b pb-4">
            <div className="flex items-center gap-2">
              <span className="text-muted-foreground w-6 text-xs">{i + 1}</span>
              <select
                className="max-w-40"
                aria-label={"Type " + (i + 1)}
                value={q.branded ? "branded" : q.words}
                onChange={(e) =>
                  update(
                    questions.map((p, j) =>
                      j === i
                        ? {
                            ...p,
                            words: e.target.value,
                            branded: e.target.value === "branded",
                            intent:
                              e.target.value === "branded"
                                ? "brand_factual"
                                : p.branded
                                  ? "problem_solution"
                                  : p.intent,
                          }
                        : p
                    )
                  )
                }
              >
                <option value="buyer">Buyer wording</option>
                <option value="category">Category wording</option>
                <option value="branded">Branded</option>
              </select>
              <Button
                className="ml-auto"
                size="icon-sm"
                variant="ghost"
                type="button"
                aria-label={"Remove question " + (i + 1)}
                onClick={() => update(questions.filter((_, j) => i !== j))}
              >
                <Trash2 />
              </Button>
            </div>
            <textarea
              aria-label={"Question " + (i + 1)}
              required
              value={q.text}
              rows={2}
              onChange={(e) =>
                update(
                  questions.map((p, j) =>
                    j === i ? { ...p, text: e.target.value } : p
                  )
                )
              }
            />
          </div>
        ))}
        <div className="flex justify-between">
          <Button
            type="button"
            variant="outline"
            disabled={questions.length >= 50}
            onClick={() =>
              update([
                ...questions,
                {
                  text: "",
                  branded: false,
                  words: "buyer",
                  intent: "problem_solution",
                },
              ])
            }
          >
            <Plus />
            Question
          </Button>
          <Button disabled={busy}>Save plan</Button>
        </div>
      </form>
      <div className="space-y-4 lg:sticky lg:top-4 lg:max-h-[95svh] lg:overflow-auto">
        {error && <p role="alert">{error}</p>}
        {note && (
          <p role="status" className="growth-panel p-4">
            {note}
          </p>
        )}
        <div className="growth-panel space-y-4 p-5">
          <h2>Providers</h2>
          {["openai", "google-ai-mode", "mistral"].map((slug) => (
            <label key={slug} className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={providers.includes(slug)}
                onChange={(e) => {
                  setProviders(
                    e.target.checked
                      ? [...providers, slug]
                      : providers.filter((p) => p !== slug)
                  );
                  setPreview(undefined);
                }}
              />
              {engine(slug)}
            </label>
          ))}
          {previous?.source === "collection" && (
            <label className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={retry}
                onChange={(e) => {
                  setRetry(e.target.checked);
                  setPreview(undefined);
                }}
              />
              Retry failed pairs only
            </label>
          )}
          <div className="text-muted-foreground border-t pt-3 text-xs">
            {dirty
              ? "Save changes before previewing."
              : retry
                ? "Only missed answers from the selected providers will be requested. Other results stay in the report."
                : total + " requests · Preview checks backend availability."}
          </div>
          <Button
            variant="outline"
            className="w-full"
            disabled={busy || dirty || !total}
            onClick={() => void run(() => measure("preview"))}
          >
            Preview run
          </Button>
          {preview && (
            <div className="space-y-2 text-sm">
              <p>
                {preview.status} · {preview.pairs} requests
              </p>
              {[...preview.issues, ...preview.hints].map((s, i) => (
                <p key={i} className="text-muted-foreground text-xs">
                  {s}
                </p>
              ))}
              {preview.status === "preview" && preview.ready && (
                <>
                  <label>
                    Measurement key
                    <Input
                      value={key}
                      onChange={(e) => setKey(e.target.value)}
                    />
                  </label>
                  <Button
                    className="w-full"
                    disabled={busy || !key}
                    onClick={() => void run(() => measure("submit"))}
                  >
                    Send {preview.pairs} requests
                  </Button>
                  {!retry && (
                    <Button
                      variant="outline"
                      className="w-full"
                      disabled={busy}
                      onClick={() => void run(() => scheduleWeekly())}
                    >
                      <CalendarClock />
                      Schedule weekly
                    </Button>
                  )}
                </>
              )}
            </div>
          )}
          {busy && <p role="status">Working…</p>}
          {collection && (
            <div className="space-y-2 border-t pt-3">
              <strong>
                {report.label} · {collection.status}
              </strong>
              {[...collection.issues, ...collection.hints].map((s, i) => (
                <p key={i} className="text-muted-foreground text-xs">
                  {s}
                </p>
              ))}
              <Button
                variant="outline"
                disabled={busy}
                onClick={() => void run(() => measure("resume"))}
              >
                Refresh results
              </Button>
            </div>
          )}
        </div>
        <div className="growth-panel space-y-3 p-5">
          <h2>Manual answers</h2>
          <p className="text-muted-foreground text-xs leading-5">
            Download a question file and fill in the answer, cited URLs and
            collection time. Leave missed questions blank. These results stay
            separate from automated runs.
          </p>
          <label>
            Provider slug
            <Input value={manual} onChange={(e) => setManual(e.target.value)} />
          </label>
          <Button
            variant="outline"
            disabled={busy || dirty || !questions.length}
            onClick={() => void run(downloadPack)}
          >
            Download questions
          </Button>
          <label>
            Import completed file
            <Input
              type="file"
              accept=".json"
              disabled={busy || dirty}
              onChange={(e) => {
                const file = e.target.files?.[0];
                e.target.value = "";
                if (file) void run(() => uploadPack(file));
              }}
            />
          </label>
        </div>
        {schedule && (
          <div className="growth-panel space-y-2 p-5">
            <h2>Weekly monitoring</h2>
            <p>
              {schedule.providers.map(engine).join(", ")} · Due{" "}
              {date(schedule.next)}
            </p>
            <p className="text-muted-foreground text-xs">
              Uses the approved plan while pnpm dev:agent is running.
            </p>
            {schedule.issues?.map((t, i) => (
              <p key={i}>{t}</p>
            ))}
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => void run(() => scheduleWeekly(true))}
            >
              Stop monitoring
            </Button>
          </div>
        )}
        {available.length > 0 && (
          <div className="growth-panel space-y-2 p-5">
            <h2>Import saved answers</h2>
            {available.map((id) => (
              <Button
                className="w-full justify-start"
                key={id}
                disabled={busy}
                variant="outline"
                onClick={() =>
                  void run(async () => {
                    await api("audit", { domain, snapshot: id });
                    await refresh(domain, id);
                    setNote("Imported " + id);
                  })
                }
              >
                <Plus />
                {id}
              </Button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
