<div align="center">

<img src="docs/banner.png" alt="tageslage.: your personal newspaper, morning and evening briefings, with sources" width="1000" />

[**Open Web App →**](https://tageslage.pages.dev)

<p>
  <img src="https://img.shields.io/badge/Next.js%2016-18181b?style=flat-square&logo=nextdotjs&logoColor=white" alt="Next.js 16">
  <img src="https://img.shields.io/badge/React%2019-18181b?style=flat-square&logo=react&logoColor=61dafb" alt="React 19">
  <img src="https://img.shields.io/badge/TypeScript-18181b?style=flat-square&logo=typescript&logoColor=3178c6" alt="TypeScript">
  <img src="https://img.shields.io/badge/Cloudflare%20Workers-18181b?style=flat-square&logo=cloudflare&logoColor=f38020" alt="Cloudflare Workers">
  <img src="https://img.shields.io/badge/Postgres-18181b?style=flat-square&logo=postgresql&logoColor=4169e1" alt="PostgreSQL">
  <img src="https://img.shields.io/badge/PWA-18181b?style=flat-square&logo=pwa&logoColor=f59e0b" alt="PWA">
  <a href="https://github.com/xyzleonn/tageslage/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/xyzleonn/tageslage/ci.yml?branch=main&label=CI&style=flat-square&color=4ade80&labelColor=18181b" alt="CI"></a>
  <a href="LICENSE"><img src="https://img.shields.io/badge/License-MIT-18181b?style=flat-square" alt="MIT"></a>
</p>

[**Features**](#features) ·
[**Run Locally**](#run-locally) ·
[**Deployment**](#deployment-cloudflare-workers) ·
[**Operations**](docs/OPERATIONS.md) ·
[**Contributing**](CONTRIBUTING.md)

</div>

---

## Overview

**tageslage.** is a personal digital newspaper. It reads your sources automatically, distills them into two daily briefings, and monitors topics you care about. Every claim links back to its source, separating confirmed facts from uncertainty.

The timezone is `Europe/Berlin`, including daylight saving time. Without an API key, it runs in **Zero-AI mode** with purely extractive summaries. Bring-your-own AI keys (BYOK) or a local Ollama instance are optional.

<p align="center">
  <img src="docs/screenshots/desktop-heute.png" alt="Today: latest news grouped by topic, with source and timestamp" width="880" />
</p>

<p align="center">
  <img src="docs/screenshots/desktop-archiv.png" alt="Archive of morning and evening briefings with search" width="430" />
  &nbsp;
  <img src="docs/screenshots/desktop-monitoring.png" alt="Monitoring: tracked topics with a change timeline" width="430" />
</p>

<p align="center">
  <img src="docs/screenshots/mobile-heute.png" alt="Today on iPhone" width="270" />
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/mobile-archiv.png" alt="Archive on iPhone" width="270" />
</p>

---

## Features

- **Two daily briefings:**
  - **Morning (08:00):** concise overview with up to 5 notable developments.
  - **Evening (20:00):** updates on ongoing stories, new decisions, votes, and releases. Unchanged items are not repeated.
- **Research pipeline:** RSS discovery (Tagesschau, Deutschlandfunk, WDR, Bundestag, Heise, Golem, ComputerBase, OpenAI, DeepMind, GitHub, NVIDIA, Steam, and more), optional Firecrawl extraction, URL normalization, clustering of similar articles, and verified source links.
- **Topic monitoring:** natural-language watchlists with a change timeline. New users and guests start with no preset topics and can add their own.
- **Provider-agnostic AI:** Google Gemini, OpenAI, NVIDIA NIM, OpenAI-compatible endpoints, and local Ollama. Research, classification, synthesis, and verification can be configured independently, with fallback routing and daily limits.
- **PWA for iPhone and desktop:** safe-area support, bottom navigation, offline page, and Web Push (VAPID, reliably activatable and testable).
- **Inbox, archive, discover, and bookmarks:** inbox, searchable briefing archive, full-text search across all stories with category and source filters, live bookmarks, and story clustering.
- **Metrics and context:** metrics block with a simple bar chart (no API key required), contextual stats in the feed, plus source images and expanded cited context on article pages.

### Security and operations

- **SSRF protection** for all fetched feeds and links (blocks internal hosts and private IP ranges, including across redirects).
- **CSRF protection** (Origin check) for mutating requests, **rate limiting**, and strict **security headers**.
- **Encrypted user keys:** BYOK API keys are stored encrypted with AES-256-GCM in the database.
- **Reliable scheduler:** jobs with atomic claiming, backoff retries, and stalled-job detection. A Cron Trigger runs every 15 minutes.
- **Health endpoint** `/api/health` reports `degraded` if no job has completed in 60 minutes.
- **CI:** lint, typecheck, tests with coverage, both builds, production server smoke test, secret scanning (gitleaks), and `pnpm audit`.

---

## Runtime paths

| Path | Purpose | Status |
| :--- | :--- | :--- |
| `pnpm dev` / `pnpm build` (Next.js) | local development, Docker standalone | supported |
| `pnpm build:vinext` + `pnpm deploy:vinext` (Cloudflare Workers) | production | **primary** |
| `pnpm worker` | standalone scheduler for Docker | optional |

Always verify changes in both builds (`pnpm build` and `pnpm build:vinext`).

---

## Run Locally

Requirements: **Node.js** and **pnpm**.

```bash
git clone https://github.com/xyzleonn/tageslage.git
cd tageslage
pnpm install
cp .env.example .env.local
pnpm dev
```

Without `DATABASE_URL` set, the app starts with a persistent embedded PostgreSQL database (`@electric-sql/pglite` under `.data/pglite`). For an external database, set `DATABASE_URL` in `.env.local` and run `pnpm db:push`.

### Commands

| Command | Description |
| :--- | :--- |
| `pnpm dev` | development server at `http://localhost:3000` |
| `pnpm lint` / `pnpm typecheck` | static checks |
| `pnpm test` / `pnpm test:coverage` | tests on an in-memory database, never `.data/` |
| `pnpm build` / `pnpm build:vinext` | Next.js and Cloudflare builds |
| `BASE_URL=… pnpm smoke` | black-box check of a running server |
| `pnpm db:generate` / `pnpm db:migrate` | Drizzle migrations |

### Database schema

The schema is created and migrated idempotently on startup (`ensureDatabaseSchema`). For managed environments, a Drizzle baseline lives in `drizzle/`. New columns belong in `src/db/schema.ts`, the bootstrap SQL, and the fast-path probe in `src/db/index.ts`.

---

## Deployment (Cloudflare Workers)

**tageslage.** runs on Cloudflare Workers via [`vinext`](https://github.com/cloudflare/vinext). The Cron Trigger (`*/15 * * * *`, see `cloudflare.config.ts`) runs briefings and monitoring checks.

1. Provision a PostgreSQL database, for example on [Neon](https://neon.tech), and have your `DATABASE_URL` ready.
2. Build and deploy:

```bash
pnpm build:vinext
pnpm dlx cf login
pnpm deploy:vinext
```

3. Set secrets (`DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `PUBLIC_MODE=true`):

```bash
pnpm dlx cf workers secrets update DATABASE_URL
```

A separate **staging** environment (`pnpm deploy:staging`, its own Worker and database branch), rollback, monitoring, and all environment variables are documented in [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

### Docker

The scheduler runs either as the standalone worker (`pnpm worker`) or via an external cron call to `POST /api/cron/tick` with `Authorization: Bearer $CRON_SECRET`.

```bash
cp .env.example .env
# Add secrets and desired API keys to .env
docker compose up -d --build
```

This starts `postgres` (PostgreSQL 17), `web` (Next.js standalone on port `3000`), and `worker` (briefings and monitoring checks).

---

## Project structure

| Directory | Contents |
| :--- | :--- |
| `src/app` | pages (Server Components) and `api/` routes |
| `src/lib/pipeline` | RSS, clustering, briefing, monitoring |
| `src/lib/scheduler` | job queue and tick |
| `src/lib/security` | SSRF protection, rate limiting, secrets, headers |
| `src/lib/ai` | provider integrations |
| `src/db` | schema and startup bootstrap |
| `scripts` | smoke test and `render-assets.swift` for banner and icon |

New API routes are built with `apiRoute` from `src/lib/api/route.ts` (auth, rate limit, error logging).

---

## License

Released under the [MIT License](LICENSE).