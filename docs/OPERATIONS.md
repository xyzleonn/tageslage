# Betrieb – tageslage.

## Umgebungsvariablen

| Variable | Pflicht in Produktion | Zweck |
|---|---|---|
| `DATABASE_URL` | ja | PostgreSQL (Neon o. ä.). Ohne Wert nutzt die lokale Entwicklung PGlite unter `.data/pglite`. |
| `SESSION_SECRET` | ja | Signiert Session- und Sync-Token-Hashes. Fehlt es, wirft die App einen Fehler. |
| `ENCRYPTION_KEY` | empfohlen | Verschlüsselt BYOK-Schlüssel. Fällt sonst auf `SESSION_SECRET` zurück. **Nach dem Setzen nie ändern**, sonst sind gespeicherte Schlüssel unlesbar. |
| `CRON_SECRET` | für HTTP-Cron | Ohne Wert antwortet `/api/cron/tick` mit 503. Der Cloudflare-Cron braucht es nicht. |
| `PUBLIC_MODE` | optional | Besuchermodus. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | optional | Bootstrap-Owner. |
| `GOOGLE_GENERATIVE_AI_API_KEY`, `OPENAI_API_KEY`, `NVIDIA_NIM_API_KEY`, `OPENAI_COMPAT_*`, `OLLAMA_*` | optional | KI-Anbieter. Ohne Schlüssel läuft der deterministische Zero-AI-Modus. |
| `FIRECRAWL_API_KEY`, `FIRECRAWL_BASE_URL` | optional | Volltext-Extraktion. |
| `NEXT_PUBLIC_VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | für Web Push | Push-Benachrichtigungen. |
| `DAILY_TOKEN_LIMIT`, `DAILY_SPEND_LIMIT_USD` | optional | Standard-Tageslimits für KI-Kosten. |
| `BRIEFING_TIMEZONE` | optional | Standard `Europe/Berlin`. |
| `PGLITE_DIR` | nur Tests | `memory://` für eine isolierte In-Memory-Datenbank. |

## Deployment (Cloudflare Workers)

1. Secrets setzen (nie in Dateien oder Commits; Optionen für den Wert siehe `pnpm dlx cf workers secrets update --help`):
   ```bash
   pnpm dlx cf workers secrets update DATABASE_URL
   pnpm dlx cf workers secrets update SESSION_SECRET
   pnpm dlx cf workers secrets update ENCRYPTION_KEY
   ```
2. Vor jedem Deploy lokal prüfen: `pnpm lint && pnpm typecheck && pnpm test && pnpm build && pnpm build:vinext`.
3. Deploy: `pnpm deploy:vinext`.
4. Danach: `BASE_URL=https://<deine-domain> pnpm smoke`.

## Staging

Staging ist ein eigener Worker `brief-staging` (aus `cloudflare.config.ts`, Mode `staging`) mit eigenen Secrets und einer eigenen Neon-Branch-Datenbank. Produktionsdaten werden nie berührt.

Einmalig einrichten:

1. Neon-Branch anlegen (Dashboard oder `neonctl branches create --name staging`) und dessen Connection-String kopieren.
2. Secrets für den Staging-Worker setzen (andere Werte als in Produktion):
   ```bash
   pnpm dlx cf workers secrets update DATABASE_URL --mode staging
   pnpm dlx cf workers secrets update SESSION_SECRET --mode staging
   pnpm dlx cf workers secrets update ENCRYPTION_KEY --mode staging
   pnpm dlx cf workers secrets update CRON_SECRET --mode staging
   ```
3. Deploy: `pnpm deploy:staging`
4. Prüfen: `BASE_URL=https://brief-staging.<account>.workers.dev pnpm smoke`

Ablauf bei jeder Änderung: erst Staging deployen und smoken, dann `pnpm deploy:vinext` für Produktion. Der Staging-Cron läuft wie in Produktion alle 15 Minuten, daher bei Bedarf KI-Schlüssel weglassen (Zero-AI-Modus).

### Web Push prüfen
Staging und Produktion verwenden getrennte VAPID-Schlüsselpaare; den privaten
Schlüssel nur als Worker-Secret setzen. Als angemeldeter Testnutzer in **Einstellungen
→ Darstellung & Push** erst Push aktivieren und dann **Test-Push senden** wählen.
Für den Hintergrundtest das Gerät unmittelbar danach auf den Home-Bildschirm
wechseln. Die Erfolgsmeldung der App bestätigt nur die Annahme durch den Push-Dienst,
nicht die Anzeige auf dem Gerät. Auf iOS muss die Web-App zum Home-Bildschirm
hinzugefügt und von dort gestartet werden.


## Rollback

- **Code:** Vorherigen Commit auschecken, `pnpm build:vinext && pnpm deploy:vinext`. Cloudflare hält außerdem frühere Versionen vor, die im Dashboard unter *Workers → Deployments* mit einem Klick zurückgesetzt werden können.
- **Schema:** Änderungen sind additiv (`ADD COLUMN IF NOT EXISTS`). Ein Code-Rollback braucht keinen Schema-Rollback.
- **Daten:** Vor riskanten Änderungen einen Neon-Branch als Snapshot erzeugen und bei Bedarf als Hauptdatenbank zurückschalten.

## Überwachung

- `GET /api/health`: 200 `ok`, 503 `degraded` (kein erfolgreicher Scheduler-Job seit einer Stunde), 500 `error` (Datenbank nicht erreichbar). Einen externen Uptime-Check auf diese URL richten.
- Logs mit Präfix `[tageslage.*]` (`api`, `cron`, `scheduler`, `rate-limit`, `health`).

## Schema ändern

1. `src/db/schema.ts` anpassen.
2. Spalte/Tabelle idempotent in `BOOTSTRAP_SQL` in `src/db/index.ts` ergänzen.
3. Den Schnelltest (`SELECT ...` im Fast Path in `ensureDatabaseSchema`) um die neue Spalte erweitern, damit bestehende Datenbanken die Änderung beim nächsten Start erhalten.
4. `pnpm db:generate` für die Drizzle-Dateien, dann einen Test ergänzen.

## Abhängigkeiten

Dependabot öffnet wöchentlich gebündelte PRs. Bewusste Pins: `next` und `eslint-config-next` (16.5.2), `tailwindcss` und `@tailwindcss/turbopack` (4.3.3) müssen zusammen angehoben werden.
