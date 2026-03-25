"use client";

/**
 * MONOLITH DASHBOARD PAGE
 * Everything needed to run the dashboard in one file: types, rate logic, cache,
 * data hook, and all UI components.
 *
 * API KEY: Set in .env.local as CURSOR_API_KEY (used by /api/usage route).
 * Supports crsr_ (personal) or key_ (Enterprise admin) tokens.
 */

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

// ─── Usage row (matches API route) ───────────────────────────────────────────

export interface UsageRow {
  date: string;
  kind: string;
  model: string;
  maxMode: string;
  inputWithCacheWrite: number;
  inputWithoutCacheWrite: number;
  cacheRead: number;
  outputTokens: number;
  totalTokens: number;
  cost: string;
}

// ─── Client-side cache (localStorage) ────────────────────────────────────────

const CACHE_KEY_PREFIX = "cursor-usage-cache";

function getCacheKey(days: number | "all") {
  return `${CACHE_KEY_PREFIX}-${days}`;
}

interface CachedUsage {
  events: UsageRow[];
  fetchedAt: string | null;
  source: "api" | "csv" | null;
  label: string | null;
  filename: string | null;
  days: number | "all";
}

function readCache(days: number | "all"): CachedUsage | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(getCacheKey(days));
    if (!raw) return null;
    const data = JSON.parse(raw) as CachedUsage;
    if (!Array.isArray(data.events)) return null;
    return { ...data, days };
  } catch {
    return null;
  }
}

function writeCache(payload: CachedUsage) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getCacheKey(payload.days), JSON.stringify(payload));
  } catch {
    // ignore
  }
}

// ─── Rate stats (from HourlyRateOverlay) ────────────────────────────────────

interface UsageRowBase {
  date: string;
  totalTokens: number;
}

interface UsageRowWithBreakdown extends UsageRowBase {
  model?: string;
  inputWithCacheWrite?: number;
  inputWithoutCacheWrite?: number;
  cacheRead?: number;
  outputTokens?: number;
}

type TphByTokenType = {
  inputWithCacheWrite: number;
  inputWithoutCacheWrite: number;
  cacheRead: number;
  outputTokens: number;
};

type ByModelRates = Record<string, { promptsPerHour: number; tokensPerHour: number }>;

const MS_PER_HOUR = 60 * 60 * 1000;
const HOURS_1 = 1;
const HOURS_24 = 24;
const DAYS_7 = 7;

function getHourKey(isoDate: string): string {
  if (!isoDate) return "";
  return isoDate.slice(0, 13);
}

function computePast1h(
  rows: UsageRowBase[]
): { promptsPerHour: number; tokensPerHour: number; hasData: boolean } {
  const now = Date.now();
  const cutoff = now - HOURS_1 * MS_PER_HOUR;
  const inWindow = rows.filter((r) => new Date(r.date).getTime() >= cutoff);
  const totalPrompts = inWindow.length;
  const totalTokens = inWindow.reduce((s, r) => s + r.totalTokens, 0);
  return {
    promptsPerHour: totalPrompts,
    tokensPerHour: totalTokens,
    hasData: totalPrompts > 0,
  };
}

function computePrevHour(
  rows: UsageRowBase[]
): { promptsPerHour: number; tokensPerHour: number; hasData: boolean } {
  const now = Date.now();
  const windowStart = now - 2 * MS_PER_HOUR;
  const windowEnd = now - MS_PER_HOUR;
  const inWindow = rows.filter((r) => {
    const t = new Date(r.date).getTime();
    return t >= windowStart && t < windowEnd;
  });
  const totalPrompts = inWindow.length;
  const totalTokens = inWindow.reduce((s, r) => s + r.totalTokens, 0);
  return {
    promptsPerHour: totalPrompts,
    tokensPerHour: totalTokens,
    hasData: totalPrompts > 0,
  };
}

/** Parse cost string (e.g. "$0.201823" or "Included") to dollars; "Included" => 0 */
function parseCostDollars(cost: string): number {
  if (!cost || !cost.startsWith("$")) return 0;
  const n = parseFloat(cost.slice(1));
  return Number.isFinite(n) ? n : 0;
}

function totalCostForWindow(
  rows: UsageRow[],
  windowMs: number
): number {
  const now = Date.now();
  const cutoff = now - windowMs;
  const inWindow = rows.filter((r) => new Date(r.date).getTime() >= cutoff);
  return inWindow.reduce((s, r) => s + parseCostDollars(r.cost), 0);
}

function computeRates(
  rows: UsageRowBase[],
  windowMs: number
): { promptsPerHour: number; tokensPerHour: number; activeHours: number } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const inWindow = rows.filter((r) => new Date(r.date).getTime() >= cutoff);
  const byHour = new Map<string, { prompts: number; tokens: number }>();

  for (const row of inWindow) {
    const key = getHourKey(row.date);
    if (!key) continue;
    const cur = byHour.get(key) ?? { prompts: 0, tokens: 0 };
    cur.prompts += 1;
    cur.tokens += row.totalTokens;
    byHour.set(key, cur);
  }

  const activeHours = byHour.size;
  if (activeHours === 0) {
    return { promptsPerHour: 0, tokensPerHour: 0, activeHours: 0 };
  }

  const totalPrompts = inWindow.length;
  const totalTokens = inWindow.reduce((s, r) => s + r.totalTokens, 0);

  return {
    promptsPerHour: totalPrompts / activeHours,
    tokensPerHour: totalTokens / activeHours,
    activeHours,
  };
}

export function formatNum(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return n.toFixed(1);
}

export function formatRate(n: number): string {
  return n >= 1 ? Math.round(n).toLocaleString() : n.toFixed(1);
}

/** Positive → muted green; down more than 40% → muted red; else gray (matches page.tsx dashboard) */
function diffPercentColor(diff: number): string {
  if (diff >= 0) return "text-emerald-600 dark:text-emerald-500";
  if (diff <= -0.4) return "text-rose-600 dark:text-rose-500";
  return "text-zinc-500 dark:text-zinc-400";
}

export type RateStats = {
  past1h: { promptsPerHour: number; tokensPerHour: number; hasData: boolean };
  prevHour: { promptsPerHour: number; tokensPerHour: number; hasData: boolean };
  past24h: { promptsPerHour: number; tokensPerHour: number; activeHours: number };
  past7d: { promptsPerHour: number; tokensPerHour: number; activeHours: number };
  diff1hVsPrev1h: { prompts: number | null; tokens: number | null };
  diff1hVs24h: { prompts: number | null; tokens: number | null };
  diff1hVs7d: { prompts: number | null; tokens: number | null };
  diff24hVs7d: { prompts: number | null; tokens: number | null };
};

function computeRateStats(rows: UsageRowBase[]): RateStats {
  const past1h = computePast1h(rows);
  const prevHour = computePrevHour(rows);
  const past24h = computeRates(rows, HOURS_24 * MS_PER_HOUR);
  const past7d = computeRates(rows, DAYS_7 * 24 * MS_PER_HOUR);
  const diff1hVsPrev1h = {
    prompts: prevHour.hasData ? (past1h.promptsPerHour - prevHour.promptsPerHour) / (prevHour.promptsPerHour || 1) : null,
    tokens: prevHour.hasData ? (past1h.tokensPerHour - prevHour.tokensPerHour) / (prevHour.tokensPerHour || 1) : null,
  };
  const diff1hVs24h = {
    prompts: past24h.promptsPerHour > 0 ? (past1h.promptsPerHour - past24h.promptsPerHour) / past24h.promptsPerHour : null,
    tokens: past24h.tokensPerHour > 0 ? (past1h.tokensPerHour - past24h.tokensPerHour) / past24h.tokensPerHour : null,
  };
  const diff1hVs7d = {
    prompts: past7d.promptsPerHour > 0 ? (past1h.promptsPerHour - past7d.promptsPerHour) / past7d.promptsPerHour : null,
    tokens: past7d.tokensPerHour > 0 ? (past1h.tokensPerHour - past7d.tokensPerHour) / past7d.tokensPerHour : null,
  };
  const diff24hVs7d = {
    prompts: past7d.promptsPerHour > 0 ? (past24h.promptsPerHour - past7d.promptsPerHour) / past7d.promptsPerHour : null,
    tokens: past7d.tokensPerHour > 0 ? (past24h.tokensPerHour - past7d.tokensPerHour) / past7d.tokensPerHour : null,
  };
  return { past1h, prevHour, past24h, past7d, diff1hVsPrev1h, diff1hVs24h, diff1hVs7d, diff24hVs7d };
}

function computeRatesWithBreakdown(
  rows: UsageRowWithBreakdown[],
  windowMs: number
): { byModel: ByModelRates; tphByTokenType: TphByTokenType } {
  const now = Date.now();
  const cutoff = now - windowMs;
  const inWindow = rows.filter((r) => new Date(r.date).getTime() >= cutoff);
  const byHour = new Map<string, { prompts: number; tokens: number }>();
  const byHourByModel = new Map<string, Map<string, { prompts: number; tokens: number }>>();
  const byHourTokenType = new Map<
    string,
    { inputWithCacheWrite: number; inputWithoutCacheWrite: number; cacheRead: number; outputTokens: number }
  >();

  const hasTokenTypes = inWindow.some(
    (r) =>
      typeof r.inputWithCacheWrite === "number" ||
      typeof r.inputWithoutCacheWrite === "number" ||
      typeof r.cacheRead === "number" ||
      typeof r.outputTokens === "number"
  );
  const hasModel = inWindow.some((r) => r.model != null && r.model !== "");

  for (const row of inWindow) {
    const key = getHourKey(row.date);
    if (!key) continue;
    const cur = byHour.get(key) ?? { prompts: 0, tokens: 0 };
    cur.prompts += 1;
    cur.tokens += row.totalTokens;
    byHour.set(key, cur);

    if (hasModel && row.model != null && row.model !== "") {
      let hourModels = byHourByModel.get(key);
      if (!hourModels) {
        hourModels = new Map();
        byHourByModel.set(key, hourModels);
      }
      const m = row.model;
      const curModel = hourModels.get(m) ?? { prompts: 0, tokens: 0 };
      curModel.prompts += 1;
      curModel.tokens += row.totalTokens;
      hourModels.set(m, curModel);
    }

    if (hasTokenTypes) {
      const curType = byHourTokenType.get(key) ?? {
        inputWithCacheWrite: 0,
        inputWithoutCacheWrite: 0,
        cacheRead: 0,
        outputTokens: 0,
      };
      curType.inputWithCacheWrite += row.inputWithCacheWrite ?? 0;
      curType.inputWithoutCacheWrite += row.inputWithoutCacheWrite ?? 0;
      curType.cacheRead += row.cacheRead ?? 0;
      curType.outputTokens += row.outputTokens ?? 0;
      byHourTokenType.set(key, curType);
    }
  }

  const activeHours = byHour.size;
  const byModel: ByModelRates = {};
  if (hasModel && activeHours > 0) {
    const modelTotals = new Map<string, { prompts: number; tokens: number }>();
    for (const hourModels of byHourByModel.values()) {
      for (const [m, v] of hourModels) {
        const t = modelTotals.get(m) ?? { prompts: 0, tokens: 0 };
        t.prompts += v.prompts;
        t.tokens += v.tokens;
        modelTotals.set(m, t);
      }
    }
    for (const [m, t] of modelTotals) {
      byModel[m] = {
        promptsPerHour: t.prompts / activeHours,
        tokensPerHour: t.tokens / activeHours,
      };
    }
  }

  let tphByTokenType: TphByTokenType = {
    inputWithCacheWrite: 0,
    inputWithoutCacheWrite: 0,
    cacheRead: 0,
    outputTokens: 0,
  };
  if (hasTokenTypes && activeHours > 0) {
    for (const v of byHourTokenType.values()) {
      tphByTokenType.inputWithCacheWrite += v.inputWithCacheWrite;
      tphByTokenType.inputWithoutCacheWrite += v.inputWithoutCacheWrite;
      tphByTokenType.cacheRead += v.cacheRead;
      tphByTokenType.outputTokens += v.outputTokens;
    }
    tphByTokenType = {
      inputWithCacheWrite: tphByTokenType.inputWithCacheWrite / activeHours,
      inputWithoutCacheWrite: tphByTokenType.inputWithoutCacheWrite / activeHours,
      cacheRead: tphByTokenType.cacheRead / activeHours,
      outputTokens: tphByTokenType.outputTokens / activeHours,
    };
  }

  return { byModel, tphByTokenType };
}

export type RateStatsWithBreakdown = RateStats & {
  past24hByModel: ByModelRates;
  past7dByModel: ByModelRates;
  past24hTphByTokenType: TphByTokenType;
  past7dTphByTokenType: TphByTokenType;
};

function computeRateStatsWithBreakdown(rows: UsageRowWithBreakdown[]): RateStatsWithBreakdown {
  const base = computeRateStats(rows);
  const past24hBreakdown = computeRatesWithBreakdown(rows, HOURS_24 * MS_PER_HOUR);
  const past7dBreakdown = computeRatesWithBreakdown(rows, DAYS_7 * 24 * MS_PER_HOUR);
  return {
    ...base,
    past24hByModel: past24hBreakdown.byModel,
    past7dByModel: past7dBreakdown.byModel,
    past24hTphByTokenType: past24hBreakdown.tphByTokenType,
    past7dTphByTokenType: past7dBreakdown.tphByTokenType,
  };
}

// ─── Inline useUsageData (fetches from /api/usage; API key in .env) ───────────

const REFRESH_INTERVAL_MS = 60_000;

function useUsageData(days: number) {
  const [events, setEvents] = useState<UsageRow[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [lastRefreshAt, setLastRefreshAt] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const fetchUsage = useCallback(
    async (signal?: AbortSignal, backgroundRefresh = false) => {
      if (!backgroundRefresh) setLoading(true);
      if (!backgroundRefresh) setError(null);
      try {
        const res = await fetch(`/api/usage?days=${days}`, {
          signal,
          cache: "no-store",
        });
        const json = await res.json();
        if (!res.ok) {
          if (!backgroundRefresh) setError(json.error ?? `HTTP ${res.status}`);
          return;
        }
        const nextEvents = json.events ?? [];
        const nextFetchedAt = json.fetchedAt ?? null;
        setEvents(nextEvents);
        setFetchedAt(nextFetchedAt);
        setLastRefreshAt(Date.now());
        writeCache({
          events: nextEvents,
          fetchedAt: nextFetchedAt,
          source: json.source ?? null,
          label: json.label ?? null,
          filename: json.filename ?? null,
          days,
        });
      } catch (err) {
        if ((err as Error).name !== "AbortError") {
          setError(err instanceof Error ? err.message : String(err));
        }
      } finally {
        setLoading(false);
      }
    },
    [days]
  );

  useEffect(() => {
    const cached = readCache(days);
    if (cached && cached.events.length > 0) {
      setEvents(cached.events);
      setFetchedAt(cached.fetchedAt);
      setLastRefreshAt(Date.now());
      setLoading(false);
      setError(null);
    }
  }, [days]);

  useEffect(() => {
    const controller = new AbortController();
    const cached = readCache(days);
    const backgroundRefresh = !!(cached && cached.events.length > 0);
    fetchUsage(controller.signal, backgroundRefresh);

    timerRef.current = setInterval(() => {
      fetchUsage(undefined, true);
    }, REFRESH_INTERVAL_MS);

    return () => {
      controller.abort();
      if (timerRef.current) clearInterval(timerRef.current);
    };
  }, [fetchUsage]);

  return { events, fetchedAt, lastRefreshAt, loading, error };
}

// ─── Next refresh progress ring ──────────────────────────────────────────────

function NextRefreshRing({ lastRefreshAt }: { lastRefreshAt: number | null }) {
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    if (lastRefreshAt == null) {
      setProgress(0);
      return;
    }
    const tick = () => {
      const elapsed = Date.now() - lastRefreshAt;
      const p = Math.min(100, (elapsed / REFRESH_INTERVAL_MS) * 100);
      setProgress(p);
    };
    tick();
    const id = setInterval(tick, 1000);
    return () => clearInterval(id);
  }, [lastRefreshAt]);

  if (lastRefreshAt == null) return null;

  const r = 9;
  const circumference = 2 * Math.PI * r;
  const strokeDashoffset = circumference - (progress / 100) * circumference;

  return (
    <span className="relative inline-flex shrink-0" title="Next refresh">
      <svg width={24} height={24} className="-rotate-90" aria-hidden>
        <circle
          cx={12}
          cy={12}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          className="text-zinc-700"
        />
        <circle
          cx={12}
          cy={12}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={2}
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={strokeDashoffset}
          className="text-zinc-400 transition-[stroke-dashoffset] duration-1000"
        />
      </svg>
    </span>
  );
}

// ─── Inline UI components ────────────────────────────────────────────────────

interface DiffItem {
  prompts: number | null;
  tokens: number | null;
}

interface RateStatsCardProps {
  title: string;
  subtitle: string;
  promptsPerHour: number;
  tokensPerHour: number;
  diffVsPrev?: DiffItem | null;
  diffVs24h?: DiffItem | null;
  diffVs7d?: DiffItem | null;
  /** Total cost in dollars for this period (shown bottom right) */
  totalCost?: number;
  /** When true, use muted gray styling (Past 24h / 7d) to match main page dashboard */
  muted?: boolean;
  /** When true and both values are zero, fill card with moon crescent instead */
  emptyStateMoon?: boolean;
  /** When true, always show moon (e.g. for testing – hold S key) */
  forceShowMoon?: boolean;
}

function MoonCrescentIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 100 100" className={className} aria-hidden>
      <path
        d="M72 16
           A 42 42 0 1 0 72 84
           A 36 36 0 1 1 72 16 Z"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        transform="translate(5 0) rotate(-20 50 50)"
      />
    </svg>
  );
}

function RateStatsCard({
  title,
  subtitle,
  promptsPerHour,
  tokensPerHour,
  diffVsPrev,
  diffVs24h,
  diffVs7d,
  totalCost,
  muted = false,
  emptyStateMoon = false,
  forceShowMoon = false,
}: RateStatsCardProps) {
  const bothZero = promptsPerHour === 0 && tokensPerHour === 0;
  const showMoon = (emptyStateMoon && bothZero) || forceShowMoon;

  const hasDiffs =
    (diffVsPrev && (diffVsPrev.prompts !== null || diffVsPrev.tokens !== null)) ||
    (diffVs24h && (diffVs24h.prompts !== null || diffVs24h.tokens !== null)) ||
    (diffVs7d && (diffVs7d.prompts !== null || diffVs7d.tokens !== null));

  const cardBg = muted ? "bg-zinc-900/70" : "bg-zinc-900";
  const numberColor = muted ? "text-zinc-500" : "text-zinc-50";
  const labelColor = muted ? "text-zinc-600" : "text-zinc-400";

  if (showMoon) {
    return (
      <div className={`relative flex aspect-square items-center justify-center overflow-hidden rounded-lg border border-zinc-800 ${cardBg} p-3 sm:p-4`}>
        <div className="absolute inset-0 flex items-center justify-center">
          <MoonCrescentIcon className="h-full w-full max-h-[85%] max-w-[85%] text-zinc-400" />
        </div>
      </div>
    );
  }

  return (
    <div className={`relative aspect-square rounded-lg border border-zinc-800 ${cardBg} p-3 sm:p-4 ${muted ? "text-zinc-500" : ""}`}>
      {hasDiffs && (
        <div className="absolute right-2 top-2 text-right text-[10px] tabular-nums">
          {diffVsPrev && (diffVsPrev.prompts !== null || diffVsPrev.tokens !== null) && (
            <div className="mb-1">
              <div className="text-zinc-500">vs Prev hr</div>
              <div className="space-y-0.5">
                {diffVsPrev.prompts !== null && (
                  <div className={diffPercentColor(diffVsPrev.prompts)}>
                    {diffVsPrev.prompts >= 0 ? "+" : ""}
                    {(diffVsPrev.prompts * 100).toFixed(0)}% prompts
                  </div>
                )}
                {diffVsPrev.tokens !== null && (
                  <div className={diffPercentColor(diffVsPrev.tokens)}>
                    {diffVsPrev.tokens >= 0 ? "+" : ""}
                    {(diffVsPrev.tokens * 100).toFixed(0)}% tokens
                  </div>
                )}
              </div>
            </div>
          )}
          {diffVs24h && (diffVs24h.prompts !== null || diffVs24h.tokens !== null) && (
            <div className="mb-1">
              <div className="text-zinc-500">vs 24h avg</div>
              <div className="space-y-0.5">
                {diffVs24h.prompts !== null && (
                  <div className={diffPercentColor(diffVs24h.prompts)}>
                    {diffVs24h.prompts >= 0 ? "+" : ""}
                    {(diffVs24h.prompts * 100).toFixed(0)}% prompts
                  </div>
                )}
                {diffVs24h.tokens !== null && (
                  <div className={diffPercentColor(diffVs24h.tokens)}>
                    {diffVs24h.tokens >= 0 ? "+" : ""}
                    {(diffVs24h.tokens * 100).toFixed(0)}% tokens
                  </div>
                )}
              </div>
            </div>
          )}
          {diffVs7d && (diffVs7d.prompts !== null || diffVs7d.tokens !== null) && (
            <div>
              <div className="text-zinc-500">vs 7d avg</div>
              <div className="space-y-0.5">
                {diffVs7d.prompts !== null && (
                  <div className={diffPercentColor(diffVs7d.prompts)}>
                    {diffVs7d.prompts >= 0 ? "+" : ""}
                    {(diffVs7d.prompts * 100).toFixed(0)}% prompts
                  </div>
                )}
                {diffVs7d.tokens !== null && (
                  <div className={diffPercentColor(diffVs7d.tokens)}>
                    {diffVs7d.tokens >= 0 ? "+" : ""}
                    {(diffVs7d.tokens * 100).toFixed(0)}% tokens
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}
      <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
        {title}
      </div>
      <div className={`mb-2 text-[9px] ${labelColor}`}>{subtitle}</div>
      <div className="space-y-2">
        <div>
          <div className={`text-2xl font-bold tabular-nums sm:text-3xl ${numberColor}`}>
            {formatRate(promptsPerHour)}
          </div>
          <div className={`text-xs ${labelColor}`}>prompts / hr</div>
        </div>
        <div>
          <div className={`text-2xl font-bold tabular-nums sm:text-3xl ${numberColor}`}>
            {formatNum(tokensPerHour)}
          </div>
          <div className={`text-xs ${labelColor}`}>tokens / hr</div>
        </div>
      </div>
      {totalCost !== undefined && totalCost >= 0 && (
        <div className={`absolute bottom-2 right-2 text-right text-2xl font-bold tabular-nums sm:text-3xl ${numberColor}`}>
          ${totalCost.toFixed(2)}
        </div>
      )}
    </div>
  );
}

function AllTimeSummaryBar({
  periodLabel,
  prompts,
  tokens,
  modelCount,
}: {
  periodLabel: string;
  prompts: number;
  tokens: number;
  modelCount: number;
}) {
  return (
    <div className="shrink-0 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 sm:px-4 sm:py-3">
      <div className="flex flex-wrap items-center justify-center gap-6 font-mono text-zinc-100">
        <div className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
          {periodLabel}
        </div>
        <div className="flex items-baseline gap-1">
          <span className="text-lg font-bold tabular-nums sm:text-xl">
            {prompts.toLocaleString()}
          </span>
          <span className="text-xs text-zinc-400">prompts</span>
        </div>
        <div className="flex items-baseline gap-1">
          <span className="text-lg font-bold tabular-nums sm:text-xl">
            {tokens.toLocaleString()}
          </span>
          <span className="text-xs text-zinc-400">tokens</span>
        </div>
        {modelCount > 0 && (
          <div className="flex items-baseline gap-1">
            <span className="text-lg font-bold tabular-nums sm:text-xl">
              {modelCount}
            </span>
            <span className="text-xs text-zinc-400">
              model{modelCount !== 1 ? "s" : ""}
            </span>
          </div>
        )}
      </div>
    </div>
  );
}

function DashboardContent({
  rateStats,
  periodLabel,
  allTimePrompts,
  allTimeTokens,
  uniqueModels,
  costPast1h,
  costPast24h,
  costPast7d,
}: {
  rateStats: RateStatsWithBreakdown;
  periodLabel: string;
  allTimePrompts: number;
  allTimeTokens: number;
  uniqueModels: string[];
  costPast1h: number;
  costPast24h: number;
  costPast7d: number;
}) {
  const [sKeyHeld, setSKeyHeld] = useState(false);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "s" || e.key === "S") setSKeyHeld(true);
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (e.key === "s" || e.key === "S") setSKeyHeld(false);
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, []);

  return (
    <div className="flex w-full flex-1 flex-col items-center justify-center gap-2 p-2 sm:p-3">
      <div className="flex w-[85%] min-w-0 flex-col gap-2 sm:gap-3">
        <div className="grid gap-2 sm:gap-3 md:grid-cols-3">
        <RateStatsCard
          title="Past 1 Hour"
          subtitle="last 60 minutes"
          promptsPerHour={rateStats.past1h.promptsPerHour}
          tokensPerHour={rateStats.past1h.tokensPerHour}
          diffVsPrev={rateStats.diff1hVsPrev1h}
          diffVs24h={rateStats.diff1hVs24h}
          diffVs7d={rateStats.diff1hVs7d}
          totalCost={costPast1h}
          emptyStateMoon
          forceShowMoon={sKeyHeld}
        />
        <RateStatsCard
          title="Past 24 Hours"
          subtitle={`${rateStats.past24h.activeHours} active hr${rateStats.past24h.activeHours !== 1 ? "s" : ""}`}
          promptsPerHour={rateStats.past24h.promptsPerHour}
          tokensPerHour={rateStats.past24h.tokensPerHour}
          totalCost={costPast24h}
          muted
        />
        <RateStatsCard
          title="Past 7 Days"
          subtitle={`${rateStats.past7d.activeHours} active hr${rateStats.past7d.activeHours !== 1 ? "s" : ""}`}
          promptsPerHour={rateStats.past7d.promptsPerHour}
          tokensPerHour={rateStats.past7d.tokensPerHour}
          totalCost={costPast7d}
          muted
        />
        </div>

        <AllTimeSummaryBar
          periodLabel={periodLabel}
          prompts={allTimePrompts}
          tokens={allTimeTokens}
          modelCount={uniqueModels.length}
        />
      </div>
    </div>
  );
}

// ─── Page ────────────────────────────────────────────────────────────────────

export default function DashboardPage() {
  const days = 7;
  const { events, loading, error, fetchedAt, lastRefreshAt } = useUsageData(days);

  const { rateStats, allTimePrompts, allTimeTokens, uniqueModels, costPast1h, costPast24h, costPast7d } = useMemo(() => {
    const list = events;
    const stats = computeRateStatsWithBreakdown(list as UsageRowWithBreakdown[]);
    const prompts = list.length;
    const tokens = list.reduce((s, r) => s + r.totalTokens, 0);
    const models = [...new Set(list.map((r) => r.model || "unknown"))].sort();
    const costPast1h = totalCostForWindow(list, HOURS_1 * MS_PER_HOUR);
    const costPast24h = totalCostForWindow(list, HOURS_24 * MS_PER_HOUR);
    const costPast7d = totalCostForWindow(list, DAYS_7 * 24 * MS_PER_HOUR);
    return {
      rateStats: stats,
      allTimePrompts: prompts,
      allTimeTokens: tokens,
      uniqueModels: models,
      costPast1h,
      costPast24h,
      costPast7d,
    };
  }, [events]);

  return (
    <div className="flex min-h-screen w-full flex-col bg-zinc-950">
      <header className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-800 px-3 py-2 sm:px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2 sm:gap-3">
          <h1 className="text-sm font-semibold text-zinc-50 sm:text-base">
            Usage Dashboard
          </h1>
          {fetchedAt && (
            <>
              <span className="text-[10px] text-zinc-500 sm:text-xs">
                Last updated{" "}
                {new Date(fetchedAt).toLocaleTimeString("en-US", {
                  hour: "numeric",
                  minute: "2-digit",
                  second: "2-digit",
                })}
              </span>
              <NextRefreshRing lastRefreshAt={lastRefreshAt} />
            </>
          )}
        </div>
        <Link
          href="/"
          className="rounded border border-zinc-700 px-2 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800 sm:text-sm"
          aria-label="Back to usage"
        >
          ← Back
        </Link>
      </header>

      {error && (
        <div className="shrink-0 border-b border-red-800 bg-red-950/50 px-3 py-2 text-sm text-red-300 sm:px-4">
          <strong>Error:</strong> {error}
        </div>
      )}

      {loading && events.length === 0 ? (
        <div className="flex items-center justify-center py-20">
          <div className="flex flex-col items-center gap-2 text-zinc-400">
            <span
              className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-zinc-600 border-t-zinc-400"
              aria-hidden
            />
            <span>Loading usage data…</span>
          </div>
        </div>
      ) : events.length > 0 ? (
        <div className="flex min-h-0 flex-1 flex-col items-center justify-center">
          <DashboardContent
            rateStats={rateStats}
            periodLabel="Past 7 days"
            allTimePrompts={allTimePrompts}
            allTimeTokens={allTimeTokens}
            uniqueModels={uniqueModels}
            costPast1h={costPast1h}
            costPast24h={costPast24h}
            costPast7d={costPast7d}
          />
        </div>
      ) : !error ? (
        <div className="flex items-center justify-center py-20 text-zinc-400">
          No usage events found for the selected period.
        </div>
      ) : null}
    </div>
  );
}
