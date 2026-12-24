<div align="center">

<img src="docs/banner.png" alt="tageslage.: deine persönliche Zeitung, Briefings morgens und abends, mit Quellen" width="1000" />

[**Web-App öffnen →**](https://tageslage.pages.dev)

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

[**Funktionen**](#funktionen) ·
[**Lokal starten**](#lokal-starten) ·
[**Deployment**](#deployment-cloudflare-workers) ·
[**Betrieb**](docs/OPERATIONS.md) ·
[**Mitmachen**](CONTRIBUTING.md)

</div>

---

## Überblick

**tageslage.** ist eine persönliche digitale Zeitung. Sie liest deine Quellen selbst, fasst sie zu zwei Briefings pro Tag zusammen und beobachtet Themen, die du verfolgst. Jede Aussage hat einen Link zur Quelle, Fakten und Unsicheres werden getrennt.

Die Zeitzone ist `Europe/Berlin`, Sommer- und Winterzeit sind eingerechnet. Ohne API-Schlüssel läuft sie im **Zero-AI-Modus** mit rein extraktiven Zusammenfassungen. Eigene KI-Schlüssel (BYOK) oder ein lokales Ollama sind optional.

<p align="center">
  <img src="docs/screenshots/desktop-heute.png" alt="Heute: aktuelle Meldungen nach Themen, mit Quelle und Uhrzeit" width="880" />
</p>

<p align="center">
  <img src="docs/screenshots/desktop-archiv.png" alt="Archiv der Morgen- und Abend-Briefings mit Suche" width="430" />
  &nbsp;
  <img src="docs/screenshots/desktop-monitoring.png" alt="Monitoring: beobachtete Themen mit Änderungs-Timeline" width="430" />
</p>

<p align="center">
  <img src="docs/screenshots/mobile-heute.png" alt="Heute auf dem iPhone" width="270" />
  &nbsp;&nbsp;&nbsp;
  <img src="docs/screenshots/mobile-archiv.png" alt="Archiv auf dem iPhone" width="270" />
</p>

---

## Funktionen

- **Zwei Briefings pro Tag:**
  - **Morgen (08:00):** kompakter Überblick mit bis zu 5 relevanten Entwicklungen.
  - **Abend (20:00):** Updates zu laufenden Themen, neue Entscheidungen, Abstimmungen und Releases. Unveränderte Meldungen wiederholt es nicht.
- **Recherche-Pipeline:** RSS-Discovery (Tagesschau, Deutschlandfunk, WDR, Bundestag, Heise, Golem, ComputerBase, OpenAI, DeepMind, GitHub, NVIDIA, Steam und weitere), optionale Firecrawl-Extraktion, URL-Normalisierung, Clustering ähnlicher Meldungen und verifizierte Quellenlinks.
- **Themen-Monitoring:** Beobachtungsaufträge in natürlicher Sprache mit Änderungs-Timeline. Neue Nutzer und Gäste starten ohne vorgegebene Themen und können eigene anlegen.
- **Provider-agnostische KI:** Google Gemini, OpenAI, NVIDIA NIM, OpenAI-kompatible Endpunkte und lokales Ollama. Recherche, Klassifikation, Synthese und Verifikation lassen sich getrennt konfigurieren, mit Fallback-Routing und Tageslimits.
- **PWA für iPhone und Desktop:** Safe-Area-Support, Bottom-Navigation, Offline-Seite und Web Push (VAPID, zuverlässig aktivier- und testbar).
- **Postfach, Archiv, Entdecken & Lesezeichen:** Postfach (Inbox), durchsuchbares Archiv der Briefings, Suche über alle Meldungen mit Filtern nach Kategorie und Quelle, Live-Lesezeichen sowie Story-Clustering.
- **Kennzahlen & Kontext:** Kennzahlen-Block mit einfachem Balkendiagramm (ohne API-Key), kontextbezogene Statistiken im Feed sowie Quellenbilder und erweiterter belegter Kontext auf Artikelseiten.

### Sicherheit und Betrieb

- **SSRF-Schutz** für alle abgerufenen Feeds und Links (blockiert interne Hosts und private IP-Bereiche, auch über Weiterleitungen).
- **CSRF-Prüfung** (Origin-Check) für schreibende Anfragen, **Rate-Limiting** und strenge **Security-Header**.
- **Verschlüsselte Nutzerschlüssel:** BYOK-API-Keys liegen mit AES-256-GCM verschlüsselt in der Datenbank.
- **Zuverlässiger Scheduler:** Jobs mit atomarem Claim, Wiederholungen mit Backoff und Erkennung hängender Jobs. Ein Cron Trigger läuft alle 15 Minuten.
- **Health-Endpunkt** `/api/health` meldet `degraded`, wenn 60 Minuten lang kein Job abgeschlossen wurde.
- **CI:** Lint, Typecheck, Tests mit Coverage, beide Builds, Smoke-Test des Produktionsservers, Secret-Scan (gitleaks) und `pnpm audit`.

---

## Laufzeit-Pfade

| Pfad | Zweck | Status |
| :--- | :--- | :--- |
| `pnpm dev` / `pnpm build` (Next.js) | lokale Entwicklung, Docker-Standalone | unterstützt |
| `pnpm build:vinext` + `pnpm deploy:vinext` (Cloudflare Workers) | Produktion | **primär** |
| `pnpm worker` | eigenständiger Scheduler für Docker | optional |

Änderungen immer in beiden Builds prüfen (`pnpm build` und `pnpm build:vinext`).

---

## Lokal starten

Voraussetzungen: **Node.js** und **pnpm**.

```bash
git clone https://github.com/xyzleonn/tageslage.git
cd tageslage
pnpm install
cp .env.example .env.local
pnpm dev
```

Ohne gesetzte `DATABASE_URL` startet die App mit einer persistenten eingebetteten PostgreSQL-Datenbank (`@electric-sql/pglite` unter `.data/pglite`). Für eine externe Datenbank setzt du `DATABASE_URL` in `.env.local` und führst `pnpm db:push` aus.

### Befehle

| Befehl | Beschreibung |
| :--- | :--- |
| `pnpm dev` | Entwicklungsserver auf `http://localhost:3000` |
| `pnpm lint` / `pnpm typecheck` | statische Prüfung |
| `pnpm test` / `pnpm test:coverage` | Tests auf einer In-Memory-Datenbank, nie auf `.data/` |
| `pnpm build` / `pnpm build:vinext` | Next.js- und Cloudflare-Build |
| `BASE_URL=… pnpm smoke` | Black-Box-Prüfung eines laufenden Servers |
| `pnpm db:generate` / `pnpm db:migrate` | Drizzle-Migrationen |

### Datenbank-Schema

Das Schema wird beim Start idempotent angelegt und erweitert (`ensureDatabaseSchema`). Für verwaltete Umgebungen liegt eine Drizzle-Baseline in `drizzle/`. Neue Spalten gehören in `src/db/schema.ts`, ins Bootstrap-SQL und in den Fast-Path-Probe in `src/db/index.ts`.

---

## Deployment (Cloudflare Workers)

**tageslage.** läuft über [`vinext`](https://github.com/cloudflare/vinext) auf Cloudflare Workers. Der Cron Trigger (`*/15 * * * *`, siehe `cloudflare.config.ts`) startet Briefings und Monitoring-Checks.

1. PostgreSQL anlegen, zum Beispiel bei [Neon](https://neon.tech), und die `DATABASE_URL` bereithalten.
2. Bauen und deployen:

```bash
pnpm build:vinext
pnpm dlx cf login
pnpm deploy:vinext
```

3. Secrets setzen (`DATABASE_URL`, `SESSION_SECRET`, `ENCRYPTION_KEY`, `PUBLIC_MODE=true`):

```bash
pnpm dlx cf workers secrets update DATABASE_URL
```

Ein getrenntes **Staging** (`pnpm deploy:staging`, eigener Worker und eigene Datenbank-Branch), Rollback, Überwachung und alle Umgebungsvariablen stehen in [`docs/OPERATIONS.md`](docs/OPERATIONS.md).

### Docker

Der Scheduler läuft entweder über den eigenständigen Worker (`pnpm worker`) oder über einen externen Cron-Aufruf auf `POST /api/cron/tick` mit `Authorization: Bearer $CRON_SECRET`.

```bash
cp .env.example .env
# Secrets und gewünschte API-Schlüssel in .env eintragen
docker compose up -d --build
```

Gestartet werden `postgres` (PostgreSQL 17), `web` (Next.js-Standalone auf Port `3000`) und `worker` (Briefings und Monitoring-Checks).

---

## Projektstruktur

| Ordner | Inhalt |
| :--- | :--- |
| `src/app` | Seiten (Server Components) und `api/`-Routen |
| `src/lib/pipeline` | RSS, Clustering, Briefing, Monitoring |
| `src/lib/scheduler` | Job-Queue und Tick |
| `src/lib/security` | SSRF-Schutz, Rate-Limit, Secrets, Header |
| `src/lib/ai` | Provider-Anbindung |
| `src/db` | Schema und Start-Bootstrap |
| `scripts` | Smoke-Test und `render-assets.swift` für Banner und Icon |

Neue API-Routen werden mit `apiRoute` aus `src/lib/api/route.ts` gebaut (Login, Rate-Limit, Fehlerprotokoll).

---

## Lizenz

Veröffentlicht unter der [MIT License](LICENSE).
