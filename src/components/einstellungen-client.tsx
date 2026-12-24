"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import {
  ArrowDown,
  ArrowUp,
  Bell,
  Download,
  KeyRound,
  Plus,
  RefreshCw,
  Trash2,
} from "lucide-react";
import type { AiConfig } from "@/db/schema";
import type { ProviderStatus } from "@/lib/ai/provider-meta";
import { cn, slugify } from "@/lib/utils";
import { ThemeToggle } from "./theme-toggle";

interface InterestItem {
  id?: number;
  slug: string;
  name: string;
  priority: number;
  sortOrder: number;
  enabled: boolean;
}

interface SourceItem {
  id: number;
  name: string;
  feedUrl: string;
  categorySlug: string;
  active: boolean;
  lastError: string | null;
  lastFetchedLabel: string;
}

interface ResearchRunItem {
  id: number;
  runType: string;
  status: string;
  articlesDiscovered: number;
  articlesPublished: number;
  startedAtLabel: string;
  errorMessage: string | null;
}

interface EinstellungenProps {
  isGuest: boolean;
  isOwner: boolean;
  initialInterests: InterestItem[];
  initialPreferredLanguage?: "all" | "de" | "en";
  initialMorningTime: string;
  initialEveningTime: string;
  initialDepth: "lean" | "balanced" | "deep";
  initialTokenLimit: number;
  initialSpendLimit: number;
  initialAiConfig: AiConfig;
  providers: ProviderStatus[];
  sources: SourceItem[];
  runs: ResearchRunItem[];
  usageSummary: {
    tokensToday: number;
    spendTodayUsd: number;
    totalRequests: number;
    failedRequests: number;
  };
  vapidPublicKey: string | null;
}

type TabId = "interessen" | "zeitplan" | "ki" | "darstellung" | "system";

const RUN_TYPE_LABELS: Record<string, string> = {
  morning_briefing: "Morgen-Briefing",
  evening_briefing: "Abend-Briefing",
  rss_ingest: "RSS-Abruf",
  monitoring_check: "Monitoring-Prüfung",
};

const RUN_STATUS_LABELS: Record<string, string> = {
  completed: "Abgeschlossen",
  running: "Läuft",
  failed: "Fehlgeschlagen",
};

function urlBase64ToUint8Array(base64String: string): Uint8Array<ArrayBuffer> {
  const padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  const base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  const rawData = window.atob(base64);
  const outputArray = new Uint8Array(new ArrayBuffer(rawData.length));
  for (let i = 0; i < rawData.length; i += 1) {
    outputArray[i] = rawData.charCodeAt(i);
  }
  return outputArray;
}

export function EinstellungenClient(props: EinstellungenProps) {
  const router = useRouter();
  const [tab, setTab] = useState<TabId>("interessen");
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [testingPush, setTestingPush] = useState(false);

  // Interests state
  const [interestList, setInterestList] = useState<InterestItem[]>(
    props.initialInterests,
  );
  const [newCatName, setNewCatName] = useState("");

  // Load locally saved visitor topics in guest mode
  useEffect(() => {
    if (!props.isGuest) return;
    try {
      const raw = localStorage.getItem("tageslage_visitor_topics");
      if (!raw) return;
      const saved = JSON.parse(raw) as Array<{
        slug: string;
        name: string;
        priority?: number;
      }>;
      if (!Array.isArray(saved) || saved.length === 0) return;
      const savedSlugs = new Set(saved.map((s) => s.slug));
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setInterestList((prev) => {
        const updated = prev.map((item) => ({
          ...item,
          enabled: savedSlugs.has(item.slug),
        }));
        const existingSlugs = new Set(updated.map((u) => u.slug));
        for (const s of saved) {
          if (!existingSlugs.has(s.slug)) {
            updated.push({
              slug: s.slug,
              name: s.name,
              priority: s.priority ?? 7,
              sortOrder: updated.length,
              enabled: true,
            });
          }
        }
        return updated;
      });
    } catch {
      // Ignore storage errors
    }
  }, [props.isGuest]);

  // Schedule & Limits
  const [preferredLanguage, setPreferredLanguage] = useState<"all" | "de" | "en">(
    props.initialPreferredLanguage ?? "all",
  );
  const [morningTime, setMorningTime] = useState(props.initialMorningTime);
  const [eveningTime, setEveningTime] = useState(props.initialEveningTime);
  const [depth, setDepth] = useState(props.initialDepth);
  const [tokenLimit, setTokenLimit] = useState(props.initialTokenLimit);
  const [spendLimit, setSpendLimit] = useState(props.initialSpendLimit);

  // AI Config
  const [aiConfig, setAiConfig] = useState<AiConfig>(props.initialAiConfig);
  const [byokGemini, setByokGemini] = useState("");
  const [byokOpenai, setByokOpenai] = useState("");
  const [byokNvidia, setByokNvidia] = useState("");
  const [byokCompatUrl, setByokCompatUrl] = useState("");
  const [byokCompatKey, setByokCompatKey] = useState("");
  const [byokOllamaUrl, setByokOllamaUrl] = useState("");

  // New RSS source
  const [newSourceName, setNewSourceName] = useState("");
  const [newSourceUrl, setNewSourceUrl] = useState("");
  const [newSourceCat, setNewSourceCat] = useState(
    props.initialInterests[0]?.slug || "politik-weltgeschehen",
  );

  // Manual generation
  const [generating, setGenerating] = useState(false);

  async function savePayload(
    payload: Record<string, unknown>,
    msg: string,
  ): Promise<boolean> {
    setSaving(true);
    setNotice(null);
    try {
      const res = await fetch("/api/settings", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice(d.error || "Fehler beim Speichern.");
        return false;
      }
      setNotice(msg);
      router.refresh();
      return true;
    } catch {
      setNotice("Verbindungsfehler beim Speichern.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  function saveInterests() {
    if (props.isGuest) {
      const active = interestList
        .filter((i) => i.enabled)
        .map((i) => ({ slug: i.slug, name: i.name, priority: i.priority }));
      try {
        localStorage.setItem("tageslage_visitor_topics", JSON.stringify(active));
        setNotice(
          "Interessen lokal in diesem Browser gespeichert. Für Geräte-Sync einen Sync-Token erstellen.",
        );
      } catch {
        setNotice("Lokaler Speicher ist nicht verfügbar.");
      }
      return;
    }
    void savePayload(
      { interests: interestList },
      "Kategorien und Prioritäten gespeichert.",
    );
  }

  function moveInterest(index: number, delta: -1 | 1) {
    const next = [...interestList];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setInterestList(next.map((item, i) => ({ ...item, sortOrder: i })));
  }

  function addCategory() {
    const name = newCatName.trim();
    if (!name) return;
    const base = slugify(name) || `thema-${interestList.length + 1}`;
    let uniqueSlug = base;
    let suffix = 2;
    const existing = new Set(interestList.map((i) => i.slug));
    while (existing.has(uniqueSlug)) {
      uniqueSlug = `${base}-${suffix++}`;
    }
    setInterestList([
      ...interestList,
      {
        slug: uniqueSlug,
        name,
        priority: 6,
        sortOrder: interestList.length,
        enabled: true,
      },
    ]);
    setNewCatName("");
  }

  async function handleEnablePush() {
    if (props.isGuest) {
      setNotice(
        "Für Push-Benachrichtigungen bitte zuerst unter „Konto“ einen Sync-Token erstellen.",
      );
      return;
    }
    if (!props.vapidPublicKey) {
      setNotice("Web Push ist auf dieser Instanz derzeit nicht aktiviert.");
      return;
    }
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setNotice("Web Push wird von diesem Browser nicht unterstützt.");
      return;
    }
    try {
      const perm = await Notification.requestPermission();
      if (perm !== "granted") {
        setNotice("Benachrichtigungs-Berechtigung wurde nicht erteilt.");
        return;
      }
      const reg = await navigator.serviceWorker.ready;
      const sub = await reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(props.vapidPublicKey),
      });
      const res = await fetch("/api/push/subscribe", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(sub.toJSON()),
      });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice(d.error || "Push-Anmeldung konnte nicht gespeichert werden.");
        return;
      }
      setNotice("Web Push Benachrichtigungen aktiviert.");
    } catch {
      setNotice("Web Push konnte in diesem Browser nicht eingerichtet werden.");
    }
  }

  async function handleTestPush() {
    if (props.isGuest || !props.vapidPublicKey) return;
    if (!("serviceWorker" in navigator) || !("PushManager" in window)) {
      setNotice("Web Push wird von diesem Browser nicht unterstützt.");
      return;
    }
    setTestingPush(true);
    try {
      const reg = await navigator.serviceWorker.getRegistration();
      const sub = await reg?.pushManager.getSubscription();
      if (!sub) {
        setNotice("Bitte aktiviere Push zuerst auf diesem Gerät.");
        return;
      }
      const res = await fetch("/api/push/test", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ endpoint: sub.endpoint }),
      });
      const data = (await res.json().catch(() => ({}))) as { error?: string };
      setNotice(res.ok ? "Test an den Push-Dienst übergeben." : (data.error || "Push-Test fehlgeschlagen."));
    } catch {
      setNotice("Push-Test fehlgeschlagen.");
    } finally {
      setTestingPush(false);
    }
  }

  async function triggerBriefing(edition: "morning" | "evening") {
    if (props.isGuest) {
      setNotice("Bitte erstelle zuerst einen Sync-Token, um eigene Briefings zu generieren.");
      return;
    }
    setGenerating(true);
    setNotice(null);
    try {
      const res = await fetch("/api/briefings/generate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ edition, force: true }),
      });
      if (res.ok) {
        const d = (await res.json()) as { articlesPublished: number };
        setNotice(
          `${edition === "morning" ? "Morgen" : "Abend"}-Briefing generiert (${d.articlesPublished} Artikel).`,
        );
        router.refresh();
      } else {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        setNotice(d.error || "Briefing-Generierung fehlgeschlagen.");
      }
    } finally {
      setGenerating(false);
    }
  }

  const sourcesWithErrors: SourceItem[] = [];
  const otherSources: SourceItem[] = [];
  for (const source of props.sources) {
    if (source.active && source.lastError) {
      sourcesWithErrors.push(source);
    } else {
      otherSources.push(source);
    }
  }

  const tabs: Array<{ id: TabId; label: string }> = [
    { id: "interessen", label: "Interessen" },
    { id: "zeitplan", label: "Zeitplan & Limits" },
    { id: "ki", label: "KI-Modelle" },
    { id: "darstellung", label: "Darstellung & Push" },
    { id: "system", label: "System & Kosten" },
  ];

  return (
    <div className="space-y-6">
      <header className="space-y-4 border-b border-[var(--border-hairline)] pb-5">
        <div>
          <p className="text-xs font-medium uppercase tracking-wider text-[var(--text-muted)]">
            Konfiguration & Betrieb
          </p>
          <h1 className="mt-1 font-editorial text-3xl font-medium tracking-tight">
            Einstellungen
          </h1>
        </div>

        <div className="scroll-fade-x no-scrollbar flex gap-5 overflow-x-auto pr-6 text-xs font-medium">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              aria-pressed={tab === t.id}
              onClick={() => {
                setTab(t.id);
                setNotice(null);
              }}
              className={cn(
                "shrink-0 whitespace-nowrap pb-1.5 border-b-2 transition-colors",
                tab === t.id
                  ? "border-[var(--text-primary)] text-[var(--text-primary)]"
                  : "border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]",
              )}
            >
              {t.label}
            </button>
          ))}
        </div>
      </header>

      {props.isGuest && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-3 text-xs">
          <p className="text-[var(--text-secondary)]">
            <strong className="font-medium text-[var(--text-primary)]">
              Besucher-Modus:
            </strong>{" "}
            Interessen & Darstellung werden lokal gespeichert. Für Zeitpläne,
            eigene KI-Schlüssel und Geräte-Sync benötigst du einen Sync-Token.
          </p>
          <Link
            href="/konto"
            className="inline-flex shrink-0 items-center gap-1.5 rounded-md bg-[var(--accent-ink)] px-3 py-1.5 font-medium text-[var(--accent-ink-fg)] hover:opacity-90"
          >
            <KeyRound className="h-3.5 w-3.5" />
            <span>Sync-Token erstellen</span>
          </Link>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] px-4 py-2.5 text-xs text-[var(--text-primary)]"
        >
          {notice}
        </div>
      )}

      {/* TAB 1: Interessen */}
      {tab === "interessen" && (
        <section className="space-y-4">
          <div className="flex gap-2">
            <input
              type="text"
              value={newCatName}
              onChange={(e) => setNewCatName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  addCategory();
                }
              }}
              aria-label="Neue Kategorie hinzufügen"
              placeholder="Neue Kategorie hinzufügen …"
              className="flex-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-sm outline-none focus:border-[var(--text-primary)]"
            />
            <button
              type="button"
              onClick={addCategory}
              className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3 py-2 text-xs font-medium hover:bg-[var(--bg-subtle)]"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>Hinzufügen</span>
            </button>
          </div>

          <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {interestList.map((item, idx) => (
              <div
                key={`${item.slug}-${idx}`}
                className="flex flex-col gap-2.5 p-3.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="flex min-w-0 items-center gap-3">
                  <input
                    id={`cat-enabled-${idx}`}
                    type="checkbox"
                    checked={item.enabled}
                    aria-label={`${item.name} aktivieren`}
                    onChange={(e) => {
                      const next = [...interestList];
                      next[idx] = { ...item, enabled: e.target.checked };
                      setInterestList(next);
                    }}
                  />
                  <label
                    htmlFor={`cat-enabled-${idx}`}
                    className="truncate text-sm font-medium"
                  >
                    {item.name}
                  </label>
                </div>

                <div className="flex items-center justify-between gap-2 pl-6 sm:justify-end sm:pl-0">
                  <label
                    htmlFor={`cat-prio-${idx}`}
                    className="inline-flex items-center text-xs text-[var(--text-muted)]"
                  >
                    <span>Priorität:</span>
                    <input
                      id={`cat-prio-${idx}`}
                      type="number"
                      min={1}
                      max={10}
                      value={item.priority}
                      onChange={(e) => {
                        const next = [...interestList];
                        next[idx] = {
                          ...item,
                          priority: Math.max(
                            1,
                            Math.min(10, Number(e.target.value) || 5),
                          ),
                        };
                        setInterestList(next);
                      }}
                      className="ml-1.5 w-12 rounded border border-[var(--border-hairline)] bg-[var(--bg-page)] px-1.5 py-0.5 text-center text-xs tabular-nums"
                    />
                  </label>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => moveInterest(idx, -1)}
                      aria-label={`${item.name} nach oben`}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                    >
                      <ArrowUp className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() => moveInterest(idx, 1)}
                      aria-label={`${item.name} nach unten`}
                      className="rounded p-1 text-[var(--text-muted)] hover:bg-[var(--bg-subtle)]"
                    >
                      <ArrowDown className="h-3.5 w-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setInterestList(interestList.filter((_, i) => i !== idx))
                      }
                      aria-label={`${item.name} entfernen`}
                      className="rounded p-1 text-[var(--text-muted)] hover:text-[var(--status-alert)]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <button
            type="button"
            disabled={saving}
            onClick={saveInterests}
            className="rounded-md bg-[var(--accent-ink)] px-4 py-2 text-xs font-medium text-[var(--accent-ink-fg)] disabled:opacity-50"
          >
            {saving
              ? "Speichere …"
              : props.isGuest
                ? "Interessen lokal speichern"
                : "Interessen speichern"}
          </button>
        </section>
      )}

      {/* TAB 2: Zeitplan & Limits */}
      {tab === "zeitplan" && (
        <section className="space-y-4 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <p className="text-xs text-[var(--text-secondary)]">
            Zeitzone: <strong className="text-[var(--text-primary)]">Europe/Berlin</strong> (inkl. automatischer Sommer-/Winterzeit-Umstellung).
          </p>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label
                htmlFor="morning-time"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Morgen-Briefing
              </label>
              <input
                id="morning-time"
                type="time"
                disabled={props.isGuest}
                value={morningTime}
                onChange={(e) => setMorningTime(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-3 py-2 text-sm tabular-nums disabled:opacity-60"
              />
            </div>
            <div>
              <label
                htmlFor="evening-time"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Abend-Briefing
              </label>
              <input
                id="evening-time"
                type="time"
                disabled={props.isGuest}
                value={eveningTime}
                onChange={(e) => setEveningTime(e.target.value)}
                className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-3 py-2 text-sm tabular-nums disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-3">
            <div>
              <label
                htmlFor="research-depth"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Recherchetiefe
              </label>
              <select
                id="research-depth"
                disabled={props.isGuest}
                value={depth}
                onChange={(e) =>
                  setDepth(e.target.value as "lean" | "balanced" | "deep")
                }
                className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-3 py-2 text-sm disabled:opacity-60"
              >
                <option value="lean">Sparsam (RSS-Fokus)</option>
                <option value="balanced">Ausgewogen</option>
                <option value="deep">Tief (Volltext-Extraktion)</option>
              </select>
            </div>
            <div>
              <label
                htmlFor="token-limit"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Tages-Tokenlimit
              </label>
              <input
                id="token-limit"
                type="number"
                disabled={props.isGuest}
                value={tokenLimit}
                onChange={(e) => setTokenLimit(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-3 py-2 text-sm tabular-nums disabled:opacity-60"
              />
            </div>
            <div>
              <label
                htmlFor="spend-limit"
                className="block text-xs font-medium text-[var(--text-secondary)]"
              >
                Tages-Budget (USD)
              </label>
              <input
                id="spend-limit"
                type="number"
                step="0.25"
                disabled={props.isGuest}
                value={spendLimit}
                onChange={(e) => setSpendLimit(Number(e.target.value))}
                className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-3 py-2 text-sm tabular-nums disabled:opacity-60"
              />
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
            <div>
              <p className="text-xs font-medium text-[var(--text-secondary)]">
                Quellen-Sprache
              </p>
              <p className="text-xs text-[var(--text-muted)]">
                Steuert die Sprachauswahl für Live-Feed, Entdecken und Briefings.
              </p>
            </div>
            <div className="inline-flex rounded-md border border-[var(--border-hairline)] bg-[var(--bg-subtle)] p-0.5 text-xs">
              {(
                [
                  { id: "all", label: "Alle" },
                  { id: "de", label: "Deutsch" },
                  { id: "en", label: "International" },
                ] as const
              ).map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  disabled={props.isGuest}
                  aria-pressed={preferredLanguage === opt.id}
                  onClick={() => setPreferredLanguage(opt.id)}
                  className={cn(
                    "rounded px-2.5 py-1 font-medium disabled:opacity-60",
                    preferredLanguage === opt.id
                      ? "bg-[var(--bg-surface)] text-[var(--text-primary)]"
                      : "text-[var(--text-secondary)]",
                  )}
                >
                  {opt.label}
                </button>
              ))}
            </div>
          </div>

          <button
            type="button"
            disabled={saving || props.isGuest}
            onClick={() =>
              void savePayload(
                {
                  preferredLanguage,
                  morningTime,
                  eveningTime,
                  researchDepth: depth,
                  dailyTokenLimit: tokenLimit,
                  dailySpendLimitUsd: spendLimit,
                },
                "Zeitplan, Quellen-Sprache und Kostenlimits gespeichert.",
              )
            }
            className="rounded-md bg-[var(--accent-ink)] px-4 py-2 text-xs font-medium text-[var(--accent-ink-fg)] disabled:opacity-50"
          >
            Speichern
          </button>
        </section>
      )}

      {/* TAB 3: KI-Modelle */}
      {tab === "ki" && (
        <section className="space-y-4">
          <div className="divide-y divide-[var(--border-hairline)] rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)]">
            {props.providers.map((p) => (
              <div
                key={p.id}
                className="flex items-center justify-between gap-3 px-4 py-3"
              >
                <div className="min-w-0">
                  <p className="text-sm font-medium">{p.label}</p>
                  <p className="truncate text-xs text-[var(--text-muted)]">
                    {p.id === "ollama" && !p.configured
                      ? "Nur für selbst gehostete Instanzen oder öffentlichen Tunnel"
                      : p.note}
                  </p>
                </div>
                <span
                  aria-label={p.configured ? "Konfiguriert" : "Nicht konfiguriert"}
                  className={cn(
                    "h-2.5 w-2.5 shrink-0 rounded-full",
                    p.configured
                      ? "bg-[var(--status-new)]"
                      : "bg-[var(--border-hairline)]",
                  )}
                />
              </div>
            ))}
          </div>

          <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <p className="text-xs text-[var(--text-secondary)]">
              Klassifikation und Deduplizierung laufen lokal ohne KI-Kosten.
              Optionale KI-Modelle werden ausschließlich für redaktionelle
              Synthese und Fakten- bzw. Monitoring-Prüfung genutzt.
            </p>
            {(
              [
                { key: "summarization", label: "Redaktionelle Synthese" },
                { key: "verification", label: "Fakten- & Monitoring-Prüfung" },
              ] as const
            ).map((task) => {
              const route = aiConfig[task.key];
              return (
                <div
                  key={task.key}
                  className="grid gap-2 border-b border-[var(--border-hairline)] pb-3 last:border-b-0 last:pb-0 sm:grid-cols-3 sm:items-center"
                >
                  <label
                    htmlFor={`ai-provider-${task.key}`}
                    className="text-xs font-medium"
                  >
                    {task.label}
                  </label>
                  <select
                    id={`ai-provider-${task.key}`}
                    disabled={props.isGuest}
                    value={route.provider}
                    onChange={(e) =>
                      setAiConfig({
                        ...aiConfig,
                        [task.key]: {
                          ...route,
                          provider: e.target.value as typeof route.provider,
                        },
                      })
                    }
                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs disabled:opacity-60"
                  >
                    <option value="gemini">Google Gemini</option>
                    <option value="openai">OpenAI</option>
                    <option value="nvidia">NVIDIA NIM</option>
                    <option value="openai-compatible">OpenAI-kompatibel</option>
                    <option value="ollama">Ollama (Self-Hosted)</option>
                  </select>
                  <input
                    type="text"
                    aria-label={`${task.label} Modell`}
                    disabled={props.isGuest}
                    value={route.model}
                    onChange={(e) =>
                      setAiConfig({
                        ...aiConfig,
                        [task.key]: { ...route, model: e.target.value },
                      })
                    }
                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                  />
                </div>
              );
            })}

            <button
              type="button"
              disabled={saving || props.isGuest}
              onClick={() =>
                void savePayload(
                  { aiConfig },
                  "KI-Modellrouting gespeichert.",
                )
              }
              className="mt-2 rounded-md bg-[var(--accent-ink)] px-4 py-2 text-xs font-medium text-[var(--accent-ink-fg)] disabled:opacity-50"
            >
              Modell-Konfiguration speichern
            </button>
          </div>

          {/* Per-User BYOK Keys */}
          <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
            <div>
              <h2 className="text-sm font-medium">
                Eigene API-Schlüssel (BYOK · optional)
              </h2>
              <p className="mt-0.5 text-xs text-[var(--text-secondary)]">
                Ohne Schlüssel arbeitet tageslage. im kostenlosen Extraktions-Modus. Hinterlegte Schlüssel werden verschlüsselt gespeichert und niemals im Klartext zurückgesendet.
              </p>
            </div>

            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label
                  htmlFor="byok-gemini"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Google Gemini API Key
                </label>
                <input
                  id="byok-gemini"
                  type="password"
                  disabled={props.isGuest}
                  placeholder="AIza… (leer lassen = unverändert)"
                  value={byokGemini}
                  onChange={(e) => setByokGemini(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="byok-openai"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  OpenAI API Key
                </label>
                <input
                  id="byok-openai"
                  type="password"
                  disabled={props.isGuest}
                  placeholder="sk-… (leer lassen = unverändert)"
                  value={byokOpenai}
                  onChange={(e) => setByokOpenai(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="byok-nvidia"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  NVIDIA NIM API Key
                </label>
                <input
                  id="byok-nvidia"
                  type="password"
                  disabled={props.isGuest}
                  placeholder="nvapi-… (leer lassen = unverändert)"
                  value={byokNvidia}
                  onChange={(e) => setByokNvidia(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="byok-compat-url"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  OpenRouter / Groq Base-URL
                </label>
                <input
                  id="byok-compat-url"
                  type="url"
                  disabled={props.isGuest}
                  placeholder="https://openrouter.ai/api/v1"
                  value={byokCompatUrl}
                  onChange={(e) => setByokCompatUrl(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="byok-compat-key"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  OpenRouter / Groq API Key
                </label>
                <input
                  id="byok-compat-key"
                  type="password"
                  disabled={props.isGuest}
                  placeholder="sk-or-…"
                  value={byokCompatKey}
                  onChange={(e) => setByokCompatKey(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                />
              </div>
              <div>
                <label
                  htmlFor="byok-ollama"
                  className="block text-xs font-medium text-[var(--text-secondary)]"
                >
                  Ollama Base-URL (Self-Hosted)
                </label>
                <input
                  id="byok-ollama"
                  type="url"
                  disabled={props.isGuest}
                  placeholder="https://ollama.example.com/v1"
                  value={byokOllamaUrl}
                  onChange={(e) => setByokOllamaUrl(e.target.value)}
                  className="mt-1 w-full rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 font-mono text-xs disabled:opacity-60"
                />
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                disabled={saving || props.isGuest}
                onClick={async () => {
                  const byokKeys: Record<string, string> = {};
                  if (byokGemini.trim()) byokKeys.gemini = byokGemini.trim();
                  if (byokOpenai.trim()) byokKeys.openai = byokOpenai.trim();
                  if (byokNvidia.trim()) byokKeys.nvidia = byokNvidia.trim();
                  if (byokCompatUrl.trim())
                    byokKeys.openaiCompatibleBaseUrl = byokCompatUrl.trim();
                  if (byokCompatKey.trim())
                    byokKeys.openaiCompatibleKey = byokCompatKey.trim();
                  if (byokOllamaUrl.trim())
                    byokKeys.ollamaBaseUrl = byokOllamaUrl.trim();

                  if (Object.keys(byokKeys).length === 0) {
                    setNotice("Bitte mindestens einen Schlüssel oder Endpunkt eintragen.");
                    return;
                  }

                  const ok = await savePayload(
                    { byokKeys },
                    "Persönliche API-Schlüssel verschlüsselt gespeichert.",
                  );
                  if (ok) {
                    setByokGemini("");
                    setByokOpenai("");
                    setByokNvidia("");
                    setByokCompatKey("");
                  }
                }}
                className="rounded-md bg-[var(--accent-ink)] px-4 py-2 text-xs font-medium text-[var(--accent-ink-fg)] disabled:opacity-50"
              >
                BYOK-Schlüssel speichern
              </button>

              {!props.isGuest && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() =>
                    void savePayload(
                      {
                        byokKeys: {
                          gemini: "",
                          openai: "",
                          nvidia: "",
                          openaiCompatibleKey: "",
                          openaiCompatibleBaseUrl: "",
                          ollamaBaseUrl: "",
                        },
                      },
                      "Alle gespeicherten BYOK-Schlüssel entfernt.",
                    )
                  }
                  className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-3.5 py-2 text-xs font-medium text-[var(--text-secondary)] hover:text-[var(--status-alert)] disabled:opacity-50"
                >
                  Alle Schlüssel entfernen
                </button>
              )}
            </div>
          </div>
        </section>
      )}

      {/* TAB 4: Darstellung & Push */}
      {tab === "darstellung" && (
        <section className="space-y-5 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <p className="text-sm font-medium">Erscheinungsbild</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Hell, Dunkel oder automatisch nach Systemeinstellung.
              </p>
            </div>
            <ThemeToggle isGuest={props.isGuest} />
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
            <div>
              <p className="text-sm font-medium">Web Push Benachrichtigungen</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Informiert bei neuen Briefings und verifizierten Monitoring-Änderungen.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={handleEnablePush}
                disabled={props.isGuest || !props.vapidPublicKey}
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                <Bell className="h-3.5 w-3.5" />
                <span>
                  {!props.vapidPublicKey
                    ? "Push nicht aktiviert"
                    : "Push aktivieren"}
                </span>
              </button>
              <button
                type="button"
                onClick={handleTestPush}
                disabled={props.isGuest || !props.vapidPublicKey || testingPush}
                className="rounded-md border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)] disabled:opacity-50"
              >
                Test-Push senden
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[var(--border-hairline)] pt-4">
            <div>
              <p className="text-sm font-medium">Eigene Daten exportieren</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Vollständiger JSON-Export deiner Briefings, Lesezeichen und Einstellungen (ohne API-Schlüssel).
              </p>
            </div>
            {props.isGuest ? (
              <Link
                href="/konto"
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-subtle)]"
              >
                <KeyRound className="h-3.5 w-3.5" />
                <span>Sync-Token erforderlich</span>
              </Link>
            ) : (
              <a
                href="/api/user/export"
                download
                className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
              >
                <Download className="h-3.5 w-3.5" />
                <span>JSON-Export</span>
              </a>
            )}
          </div>
        </section>
      )}

      {/* TAB 5: System & Kosten */}
      {tab === "system" && (
        <section className="space-y-6">
          {/* Manual Trigger & Usage Metrics */}
          <div className="grid gap-3 grid-cols-2 sm:grid-cols-4">
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Tokens heute
              </p>
              <p className="mt-1 tabular-nums font-mono text-xl font-medium">
                {props.usageSummary.tokensToday.toLocaleString("de-DE")}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Kosten heute
              </p>
              <p className="mt-1 tabular-nums font-mono text-xl font-medium">
                ${props.usageSummary.spendTodayUsd.toFixed(4)}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                KI-Anfragen
              </p>
              <p className="mt-1 tabular-nums font-mono text-xl font-medium">
                {props.usageSummary.totalRequests}
              </p>
            </div>
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-4">
              <p className="text-[11px] uppercase tracking-wider text-[var(--text-muted)]">
                Fehlgeschlagen
              </p>
              <p className="mt-1 tabular-nums font-mono text-xl font-medium">
                {props.usageSummary.failedRequests}
              </p>
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              disabled={generating || props.isGuest}
              onClick={() => triggerBriefing("morning")}
              className="inline-flex items-center gap-1.5 rounded-md bg-[var(--accent-ink)] px-3.5 py-2 text-xs font-medium text-[var(--accent-ink-fg)] transition-opacity hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", generating && "animate-spin")}
              />
              <span>Jetzt Morgen-Briefing generieren</span>
            </button>
            <button
              type="button"
              disabled={generating || props.isGuest}
              onClick={() => triggerBriefing("evening")}
              className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-surface)] px-3.5 py-2 text-xs font-medium text-[var(--text-primary)] transition-colors hover:bg-[var(--bg-subtle)] disabled:cursor-not-allowed disabled:opacity-45"
            >
              <RefreshCw
                className={cn("h-3.5 w-3.5", generating && "animate-spin")}
              />
              <span>Jetzt Abend-Briefing generieren</span>
            </button>
          </div>

          {/* Owner-only Sources Health & Research Runs */}
          {props.isOwner ? (
            <>
              <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Quellen-Status ({props.sources.length})
                </h2>

                <div className="grid gap-2 sm:grid-cols-3">
                  <input
                    type="text"
                    aria-label="Quellenname"
                    placeholder="Name (z. B. Netzpolitik)"
                    value={newSourceName}
                    onChange={(e) => setNewSourceName(e.target.value)}
                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs"
                  />
                  <input
                    type="url"
                    aria-label="RSS-Feed-URL"
                    placeholder="RSS-Feed-URL (https://…)"
                    value={newSourceUrl}
                    onChange={(e) => setNewSourceUrl(e.target.value)}
                    className="rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2.5 py-1.5 text-xs"
                  />
                  <div className="flex gap-2">
                    <select
                      aria-label="Kategorie der neuen Quelle"
                      value={newSourceCat}
                      onChange={(e) => setNewSourceCat(e.target.value)}
                      className="flex-1 rounded-md border border-[var(--border-hairline)] bg-[var(--bg-page)] px-2 py-1.5 text-xs"
                    >
                      {interestList.map((c) => (
                        <option key={c.slug} value={c.slug}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      aria-label="Quelle hinzufügen"
                      onClick={async () => {
                        if (!newSourceName || !newSourceUrl) return;
                        const ok = await savePayload(
                          {
                            newSource: {
                              name: newSourceName,
                              feedUrl: newSourceUrl,
                              categorySlug: newSourceCat,
                            },
                          },
                          "Quelle hinzugefügt.",
                        );
                        if (ok) {
                          setNewSourceName("");
                          setNewSourceUrl("");
                        }
                      }}
                      className="rounded-md border border-[var(--border-hairline)] px-3 py-1.5 text-xs font-medium hover:bg-[var(--bg-subtle)]"
                    >
                      +
                    </button>
                  </div>
                </div>

                {sourcesWithErrors.length > 0 && (
                  <p className="text-xs font-medium text-[var(--status-alert)]">
                    {sourcesWithErrors.length === 1
                      ? "1 aktive Quelle mit Fehler"
                      : `${sourcesWithErrors.length} aktive Quellen mit Fehlern`}
                  </p>
                )}

                <div className="divide-y divide-[var(--border-hairline)] text-xs">
                  {[...sourcesWithErrors, ...otherSources].map((s) => (
                    <div
                      key={s.id}
                      className="flex flex-wrap items-center justify-between gap-2 py-2.5"
                    >
                      <div className="min-w-0">
                        <span className="font-medium text-[var(--text-primary)]">
                          {s.name}
                        </span>
                        <span className="ml-2 text-[var(--text-muted)] tabular-nums">
                          {s.lastFetchedLabel}
                        </span>
                        {s.lastError && (
                          <p
                            className={
                              s.active
                                ? "text-[var(--status-alert)]"
                                : "text-[var(--text-muted)]"
                            }
                          >
                            {s.lastError}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void savePayload(
                            { toggleSourceId: s.id },
                            `Quelle ${s.name} aktualisiert.`,
                          )
                        }
                        className="rounded border border-[var(--border-hairline)] px-2 py-0.5 text-[11px]"
                      >
                        {s.active ? "Aktiv" : "Deaktiviert"}
                      </button>
                    </div>
                  ))}
                </div>
              </div>

              <div className="space-y-3 rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Letzte Recherche-Läufe
                </h2>
                {props.runs.length === 0 ? (
                  <p className="text-xs text-[var(--text-muted)]">
                    Noch keine Läufe protokolliert.
                  </p>
                ) : (
                  <div className="divide-y divide-[var(--border-hairline)] text-xs">
                    {props.runs.map((r) => (
                      <div
                        key={r.id}
                        className="flex flex-wrap items-center justify-between gap-2 py-2"
                      >
                        <div>
                          <span className="font-medium">
                            {RUN_TYPE_LABELS[r.runType] || r.runType}
                          </span>
                          <span className="ml-2 text-[var(--text-muted)] tabular-nums">
                            {r.startedAtLabel}
                          </span>
                        </div>
                        <div className="tabular-nums text-[var(--text-secondary)]">
                          {RUN_STATUS_LABELS[r.status] || r.status} ·{" "}
                          {r.articlesDiscovered} entdeckt ·{" "}
                          {r.articlesPublished} veröffentlicht
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </>
          ) : (
            <div className="rounded-lg border border-[var(--border-hairline)] bg-[var(--bg-surface)] p-5 text-xs text-[var(--text-secondary)]">
              Globale RSS-Quellen und System-Logs werden zentral vom
              Instanz-Betreiber verwaltet. Deine persönliche KI-Nutzung und
              Briefing-Steuerung sind oben sichtbar.
            </div>
          )}
        </section>
      )}
    </div>
  );
}
