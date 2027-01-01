# OpenPeec

OpenPeec is a local-first AI visibility and citation-quality monitor for SEO
and content teams. It tracks prompts, provider runs, cited sources, and entity
visibility so marketers can understand how their brand appears in AI-generated
answers.

## Agent quickstart

The [OpenPeec CLI](docs/agents.md) returns one JSON object per command. Use it from an agent, a terminal or a CI job. If the stack is already running, start with `status`. Otherwise run `pnpm install` and `pnpm dev:agent` in a separate terminal for headless collection.

```sh
pnpm -s openpeec status
pnpm -s openpeec entities
pnpm -s openpeec report demoe --providers openai,google-ai-mode
```

Replace `demoe` with a slug from `entities`. These commands only read state. Use `pnpm -s openpeec help` for the machine-readable command list.

## One-command local stack

Prerequisites:

- Docker Desktop with Compose v2
- A host Codex login for prompt generation and answer analysis through Compose:
  run `codex` once so `~/.codex/auth.json` exists

Then run:

```sh
pnpm doctor
docker compose up --build
```

The full Compose stack starts:

- Dashboard: http://localhost:5999
- Local Convex API: http://localhost:3212
- Local Convex site: http://localhost:3213
- Codex bridge: http://localhost:8081
- Camoufox queue worker, prompt generation and answer analysis

The app is intentionally wired so the containerized prompt-generation worker
uses the containerized Codex bridge. Host `AI_BASE_URL` values do not leak into
Compose.

## Local development without Docker

```sh
corepack enable
corepack prepare pnpm@11.1.0 --activate
pnpm install
pnpm dev
```

Useful scripts:

- `pnpm doctor` checks Node, pnpm, Docker Compose, Compose config, and Codex auth.
- `pnpm dev` runs local Convex, Vite, the queue worker, prompt generation and
  answer analysis. It starts the local Codex bridge if needed.
- If an answer is missing analysis, open it in Responses to check the status
  or retry analysis without sending the prompt to the provider again.
  Use the reporting period in Overview to include older runs.
- `pnpm docker:dev` is the package-script alias for `docker compose up --build`.
- `pnpm check:local` runs format, typecheck, lint, and Vitest.
- `pnpm check:ci` adds the static Playwright e2e smoke suite.
- `pnpm test:e2e:vite-only` runs e2e tests without starting live Convex.

## Environment

Copy `.env.example` only when you need overrides. Defaults are local-first:

- `VITE_CONVEX_URL=http://127.0.0.1:3210` for non-Docker dev.
- Compose sets `VITE_CONVEX_URL=http://backend:3212` inside containers.
- `CODEX_BRIDGE_MODEL` and `CODEX_BRIDGE_REASONING` override model defaults
  for generation and analysis. Leave the model unset for automatic selection.
- `PEEC_RUN_INGEST_KEY` can require signed runner ingestion.
- `OPENPEEC_PROXY_URL` configures an optional HTTP proxy for Camoufox and
  Chromium runs. See [proxy setup and recovery](runner/README.md#browser-proxies).
- `E2E_FRONTEND_PORT` can move Playwright smoke tests off port `5999` when a
  local Compose stack is already running.

## CI and delivery

GitHub Actions are in `.github/workflows`:

- `ci.yml` runs formatting, typechecking, linting, Vitest, static Playwright e2e,
  and production build on every PR and `main` push.
- The CI build uploads `dist` as a short-lived artifact so every green run has a
  deployable bundle.
- `codex-review.yml` runs an automated Codex PR review when `OPENAI_API_KEY` is
  configured as a repository secret. Optional repository variables:
  `CODEX_REVIEW_MODEL` and `CODEX_REVIEW_EFFORT`.

Dependabot is configured for npm and GitHub Actions updates in
`.github/dependabot.yml`.

## Codex hooks

Repo-local hooks live in `.codex/hooks.json`. The `Stop` hook runs
`.codex/hooks/stop-review.mjs`, which checks changed code with:

```sh
pnpm format:check
pnpm typecheck
pnpm lint
pnpm test:once
```

Codex requires project-local hooks to be reviewed and trusted. Use `/hooks` in
Codex to inspect and enable them. Set `OPENPEEC_CODEX_REVIEW_HOOK=0` to skip
the local review gate for a session.
