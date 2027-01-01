export type Question = {
  text: string;
  branded: boolean;
  words: string;
  intent: string;
};
export type Profile = {
  brand: string;
  domain: string;
  buyer: string;
  task: string;
  constraint?: string;
  category: string;
  description: string;
  market: string;
  competitors: { name: string; domain: string; aliases: string[] }[];
  questions: Question[];
};
export type Source = {
  url: string;
  title?: string;
  domain: string;
  isOwned?: boolean;
};
export type Observation = {
  id?: string;
  promptId: string;
  question: string;
  provider: string;
  branded: boolean;
  captured: boolean;
  reviewed: boolean;
  status: string;
  analysis?: string;
  verdict: string;
  uncertain: boolean;
  recommended: string[];
  links: Source[];
  evidence: string;
  recommendationEvidence: { name: string; evidence: string }[];
  notes?: string;
  hint?: string;
  startedAt?: number;
  position: number | null;
};
export type Action = {
  rank: number;
  kind: string;
  question: string;
  title: string;
  fix: string;
  rivals: string[];
  sources: string[];
  providers: string[];
  runIds: string[];
};
export type Summary = {
  answers: number;
  total: number;
  discovery: number;
  branded: number;
  recommended: number;
  firstChoice: number;
  mentioned: number;
  cited: number;
  citations: number;
  ownedCitations: number;
  recognized: number;
  mistaken: number;
  reviewed: number;
  blocked: number;
  failed: number;
  pending: number;
  uncertain: number;
  analysisFailed: number;
  analysisPending: number;
};
export type Counts = { from: number; to: number; points: number | null };
export type Metrics = {
  pairs: number;
  recommended: Counts;
  mentioned: Counts;
  cited: Counts;
  firstChoice: Counts;
};
export type Comparison = Metrics & {
  before: string;
  after: string;
  control: Metrics;
  treatment: Metrics;
  provisional: boolean;
  limitation: string;
  matches: {
    question: string;
    provider: string;
    from: string;
    to: string;
    after: string;
  }[];
};
export type Report = {
  profile: Profile;
  label?: string;
  summary: Summary | null;
  rows: Observation[];
  actions: Action[];
  byProvider: Record<string, Summary>;
  byLanguage: Record<string, Summary>;
  competitors: {
    name: string;
    tracked: boolean;
    mentions: number;
    recommended: number;
    firstChoice: number;
    shareOfVoice: number | null;
    runIds: string[];
  }[];
  history: {
    label: string;
    measuredAt: number;
    answers: number;
    total: number;
    source: string;
  }[];
  site?: {
    scannedAt: string;
    pages: {
      url: string;
      status?: number;
      title?: string;
      wordCount?: number;
      schemaTypes?: string[];
      error?: string;
      canonical?: string;
      noindex?: boolean;
    }[];
    findings: {
      title: string;
      url: string;
      detail: string;
      priority: string;
      fix: string;
    }[];
    links: { pricing: string[]; docs: string[] };
    robots: { url: string; usable: boolean; blocked: string[] }[];
    sitemap: { url: string; status?: number; locations: string[] };
  };
  experiments: {
    baseline: string;
    change: string;
    url?: string;
    recordedAt: string;
  }[];
  comparison?: Comparison;
  schedule?: {
    providers: string[];
    next: string;
    status?: string;
    issues?: string[];
  };
  collection?: { status: string; hints: string[]; issues: string[] };
};
export type Catalog = { products: string[]; snapshots: string[] };
export type Plan = {
  selection: string;
  ready: boolean;
  status: string;
  key?: string;
  pairs: number;
  issues: string[];
  hints: string[];
  label?: string;
  providers: {
    slug: string;
    runnable: boolean;
    active: boolean;
    latestStatus?: string;
  }[];
};
export type RequestOptions = Record<string, unknown>;
export async function api<T>(
  command: string,
  options: RequestOptions = {}
): Promise<T> {
  const response = await fetch("/local-growth", {
    method: "POST",
    headers: { "Content-Type": "application/json", "X-OpenPeec": "growth" },
    body: JSON.stringify({ command, options }),
  });
  if (!response.headers.get("content-type")?.includes("application/json"))
    throw new Error(
      "Launch pnpm -s openpeec studio to access private data on this computer."
    );
  const result = (await response.json()) as { data: T; error?: string };
  if (!response.ok || result.error)
    throw new Error(result.error || "Could not load the workspace.");
  return result.data;
}
export const message = (err: unknown) =>
  err instanceof Error ? err.message : "Please try again.";
export const engine = (slug: string) =>
  ({
    openai: "ChatGPT",
    "google-ai-mode": "Google AI Mode",
    mistral: "Mistral",
  })[slug] || slug;
export const date = (value: string | number) =>
  new Date(value).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
export const names = (value: string) =>
  value
    .split(",")
    .map((n) => n.trim())
    .filter(Boolean);
export const validLink = (url: string) => /^https?:\/\//i.test(url);
export type Refresh = (domain: string, at?: string) => Promise<void>;
