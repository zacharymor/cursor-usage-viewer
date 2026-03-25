"use client";

import dynamic from "next/dynamic";
import { useEffect, useMemo, useRef, useState } from "react";
import { METRICS, type MetricKey } from "@/components/UsageAllTimeChart";
import {
  computeRateStatsWithBreakdown,
  formatNum,
  formatRate,
  type UsageRow as OverlayUsageRow,
} from "@/components/HourlyRateOverlay";
import type { UsageRow } from "@/app/api/usage/route";
import { useUsageData } from "@/hooks/useUsageData";

const UsageAllTimeChart = dynamic(
  () => import("@/components/UsageAllTimeChart").then((m) => m.default),
  { ssr: false, loading: () => <div className="min-h-[300px] animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800/50" /> }
);

const UsageEventsTable = dynamic(
  () => import("@/components/UsageEventsTable").then((m) => m.default),
  { ssr: false, loading: () => <div className="animate-pulse rounded bg-zinc-100 dark:bg-zinc-800/50 py-12" /> }
);

const REFRESH_INTERVAL_MS = 60_000;
const DAY_OPTIONS = ["all", 1, 7, 14, 30] as const;

/** Positive → muted green; down more than 40% → muted red; else gray */
function diffPercentColor(diff: number): string {
  if (diff >= 0) return "text-emerald-600 dark:text-emerald-500";
  if (diff <= -0.4) return "text-rose-600 dark:text-rose-500";
  return "text-zinc-500 dark:text-zinc-400";
}
const MS_PER_DAY = 24 * 60 * 60 * 1000;
type DayOption = (typeof DAY_OPTIONS)[number];

/** Placeholder so main area always renders and nav stays fluid */
function MainSkeleton() {
  return (
    <main className="flex min-h-0 flex-1 flex-col">
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-zinc-200 bg-white/80 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/80 sm:px-4">
        <div className="h-10 w-48 animate-pulse rounded bg-zinc-200 dark:bg-zinc-700" />
        <div className="h-8 w-32 animate-pulse rounded bg-zinc-200 dark:bg-zinc-700" />
      </div>
      <div className="min-h-0 flex-1 p-4">
        <div className="h-full w-full animate-pulse rounded-lg bg-zinc-100 dark:bg-zinc-800/50" />
      </div>
    </main>
  );
}

export default function Home() {
  const [days, setDays] = useState<DayOption>(1);
  const [metric, setMetric] = useState<MetricKey>("totalTokens");
  const [selectedModels, setSelectedModels] = useState<Set<string>>(new Set());
  const [isCumulative, setIsCumulative] = useState(true);
  const [tableOpen, setTableOpen] = useState(false);
  const [dashboardOpen, setDashboardOpen] = useState(false);
  const [tableRows, setTableRows] = useState<UsageRow[]>([]);
  const [headerHover, setHeaderHover] = useState(false);
  const [tooltipPage, setTooltipPage] = useState(0);
  const TOOLTIP_PAGES = 3;
  const lastCycleStartRef = useRef(Date.now());
  const [refreshProgress, setRefreshProgress] = useState(0);

  const {
    events,
    fetchedAt,
    source,
    label,
    loading,
    error,
    fetchUsage,
  } = useUsageData(days, { minRequestDays: 7 });

  const rateStats = useMemo(
    () => computeRateStatsWithBreakdown(events as OverlayUsageRow[]),
    [events]
  );

  // Track refresh cycle for progress ring
  useEffect(() => {
    lastCycleStartRef.current = Date.now();
    setRefreshProgress(0);
  }, [events]);

  useEffect(() => {
    const tick = setInterval(() => {
      const elapsed = Date.now() - lastCycleStartRef.current;
      setRefreshProgress(Math.min(1, elapsed / REFRESH_INTERVAL_MS));
    }, 200);
    return () => clearInterval(tick);
  }, []);

  useEffect(() => {
    if (!tableOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setTableOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tableOpen]);

  useEffect(() => {
    if (!dashboardOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setDashboardOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [dashboardOpen]);

  // When viewing 1d we still have 7 days in memory for the overlay; chart/table show only last 24h
  const eventsForChartAndTable = useMemo(() => {
    if (days !== 1 || events.length === 0) return events;
    const cutoff = Date.now() - MS_PER_DAY;
    return events.filter((r) => new Date(r.date).getTime() >= cutoff);
  }, [events, days]);

  const { allTimePrompts, allTimeTokens, uniqueModels } = useMemo(() => {
    const list = eventsForChartAndTable;
    const prompts = list.length;
    const tokens = list.reduce((s, r) => s + r.totalTokens, 0);
    const models = [...new Set(list.map((r) => r.model || "unknown"))].sort();
    return { allTimePrompts: prompts, allTimeTokens: tokens, uniqueModels: models };
  }, [eventsForChartAndTable]);

  const chartRows = useMemo(() => {
    if (selectedModels.size === 0) return eventsForChartAndTable;
    return eventsForChartAndTable.filter((r) =>
      selectedModels.has(r.model || "unknown")
    );
  }, [eventsForChartAndTable, selectedModels]);

  function toggleModel(model: string) {
    setSelectedModels((prev) => {
      const next = new Set(prev);
      if (next.has(model)) next.delete(model);
      else next.add(model);
      return next;
    });
  }

  function selectAllModels() {
    setSelectedModels(new Set());
  }

  // Load table data after modal is painted so Escape/Close work immediately
  useEffect(() => {
    if (!tableOpen) return;
    setTableRows([]);
    const id = requestAnimationFrame(() => {
      setTableRows(eventsForChartAndTable);
    });
    return () => cancelAnimationFrame(id);
  }, [tableOpen, eventsForChartAndTable]);

  const formattedFetchedAt = fetchedAt
    ? new Date(fetchedAt).toLocaleTimeString("en-US", {
        hour: "numeric",
        minute: "2-digit",
        second: "2-digit",
      })
    : null;

  return (
    <div className="flex h-[100dvh] max-h-[100dvh] w-full flex-col overflow-hidden">
      {/* Single main nav: All-Time Usage, token type, model filters, period, actions */}
      <header className="flex shrink-0 flex-col gap-2 border-b border-zinc-200 bg-white/95 px-3 py-2 dark:border-zinc-800 dark:bg-zinc-950/95 sm:px-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="relative min-w-0 cursor-default"
            onMouseEnter={() => { setHeaderHover(true); setTooltipPage(0); }}
            onMouseLeave={() => setHeaderHover(false)}
          >
            <h1 className="truncate text-lg font-bold tracking-tight text-zinc-900 dark:text-zinc-50 sm:text-xl">
              Cursor Usage
            </h1>
            <p className="truncate text-xs text-zinc-500 dark:text-zinc-400 sm:text-sm">
              {loading && !fetchedAt ? (
                "Loading…"
              ) : source === "api" ? ( // live only; legacy cache may have source "csv" but we don't show CSV badge
                <>
                  <span className="mr-1 inline-block rounded-full bg-zinc-500 px-1.5 py-0.5 text-[10px] font-medium text-white sm:text-xs">
                    Live
                  </span>
                  {label && <span className="text-zinc-400">{label}</span>}
                  {formattedFetchedAt && <> updated {formattedFetchedAt}</>}
                </>
              ) : null}
            </p>
            {headerHover &&
              (rateStats.past1h.hasData ||
                rateStats.past24h.activeHours > 0 ||
                rateStats.past7d.activeHours > 0) && (
                <div
                  className="absolute left-0 top-full z-50 mt-1.5 min-w-[260px] max-w-[360px] rounded-lg border border-zinc-200 bg-white p-3 text-left shadow-xl dark:border-zinc-700 dark:bg-zinc-900"
                  role="tooltip"
                >
                  {/* Page header with title + nav */}
                  <div className="mb-2 flex items-center justify-between border-b border-zinc-200 pb-1.5 dark:border-zinc-700">
                    <span className="text-xs font-semibold uppercase tracking-wide text-zinc-500 dark:text-zinc-400">
                      {tooltipPage === 0 && "Rate (active hours only)"}
                      {tooltipPage === 1 && "24h Breakdown"}
                      {tooltipPage === 2 && "7d Breakdown"}
                    </span>
                    <div className="flex items-center gap-1">
                      <button
                        onClick={(e) => { e.stopPropagation(); setTooltipPage((p) => Math.max(0, p - 1)); }}
                        disabled={tooltipPage === 0}
                        className="rounded p-0.5 text-zinc-400 transition-colors hover:text-zinc-700 disabled:opacity-30 dark:text-zinc-500 dark:hover:text-zinc-200"
                        aria-label="Previous page"
                      >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M12.707 5.293a1 1 0 010 1.414L9.414 10l3.293 3.293a1 1 0 01-1.414 1.414l-4-4a1 1 0 010-1.414l4-4a1 1 0 011.414 0z" clipRule="evenodd" /></svg>
                      </button>
                      <span className="text-[10px] tabular-nums text-zinc-400 dark:text-zinc-500">
                        {tooltipPage + 1}/{TOOLTIP_PAGES}
                      </span>
                      <button
                        onClick={(e) => { e.stopPropagation(); setTooltipPage((p) => Math.min(TOOLTIP_PAGES - 1, p + 1)); }}
                        disabled={tooltipPage === TOOLTIP_PAGES - 1}
                        className="rounded p-0.5 text-zinc-400 transition-colors hover:text-zinc-700 disabled:opacity-30 dark:text-zinc-500 dark:hover:text-zinc-200"
                        aria-label="Next page"
                      >
                        <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor"><path fillRule="evenodd" d="M7.293 14.707a1 1 0 010-1.414L10.586 10 7.293 6.707a1 1 0 011.414-1.414l4 4a1 1 0 010 1.414l-4 4a1 1 0 01-1.414 0z" clipRule="evenodd" /></svg>
                      </button>
                    </div>
                  </div>

                  {/* Page 1: Summary rates + diffs */}
                  {tooltipPage === 0 && (
                    <div className="space-y-2 text-sm">
                      <div>
                        <div className="text-[10px] font-medium uppercase text-zinc-400 dark:text-zinc-500">
                          Past 1h
                        </div>
                        <div className="font-mono text-zinc-900 dark:text-zinc-100">
                          {formatRate(rateStats.past1h.promptsPerHour)} prompts/hr ·{" "}
                          {formatNum(rateStats.past1h.tokensPerHour)} tokens/hr
                        </div>
                        <div className="text-[10px] text-zinc-400 dark:text-zinc-500">
                          last 60 min
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-medium uppercase text-zinc-400 dark:text-zinc-500">
                          Past 24h
                        </div>
                        <div className="font-mono text-zinc-500 dark:text-zinc-400">
                          {formatRate(rateStats.past24h.promptsPerHour)} prompts/hr ·{" "}
                          {formatNum(rateStats.past24h.tokensPerHour)} tokens/hr
                        </div>
                        <div className="text-[10px] text-zinc-400 dark:text-zinc-500">
                          {rateStats.past24h.activeHours} active hour
                          {rateStats.past24h.activeHours !== 1 ? "s" : ""}
                        </div>
                      </div>
                      <div>
                        <div className="text-[10px] font-medium uppercase text-zinc-400 dark:text-zinc-500">
                          Past 7 days
                        </div>
                        <div className="font-mono text-zinc-500 dark:text-zinc-400">
                          {formatRate(rateStats.past7d.promptsPerHour)} prompts/hr ·{" "}
                          {formatNum(rateStats.past7d.tokensPerHour)} tokens/hr
                        </div>
                        <div className="text-[10px] text-zinc-400 dark:text-zinc-500">
                          {rateStats.past7d.activeHours} active hour
                          {rateStats.past7d.activeHours !== 1 ? "s" : ""}
                        </div>
                      </div>
                      {(rateStats.diff1hVs24h.prompts !== null ||
                        rateStats.diff1hVs24h.tokens !== null) && (
                        <div className="border-t border-zinc-200 pt-1.5 text-[10px] dark:border-zinc-700">
                          <span className="text-zinc-500 dark:text-zinc-400">
                            1h vs 24h avg:{" "}
                          </span>
                          {rateStats.diff1hVs24h.prompts !== null && (
                            <span className={diffPercentColor(rateStats.diff1hVs24h.prompts)}>
                              {rateStats.diff1hVs24h.prompts >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs24h.prompts * 100).toFixed(0)}% prompts
                            </span>
                          )}
                          {rateStats.diff1hVs24h.prompts !== null &&
                            rateStats.diff1hVs24h.tokens !== null && (
                            <span className="text-zinc-400 dark:text-zinc-500"> · </span>
                          )}
                          {rateStats.diff1hVs24h.tokens !== null && (
                            <span className={diffPercentColor(rateStats.diff1hVs24h.tokens)}>
                              {rateStats.diff1hVs24h.tokens >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs24h.tokens * 100).toFixed(0)}% tokens
                            </span>
                          )}
                        </div>
                      )}
                      {(rateStats.diff1hVs7d.prompts !== null ||
                        rateStats.diff1hVs7d.tokens !== null) && (
                        <div className="border-t border-zinc-200 pt-1 text-[10px] dark:border-zinc-700">
                          <span className="text-zinc-500 dark:text-zinc-400">
                            1h vs 7d avg:{" "}
                          </span>
                          {rateStats.diff1hVs7d.prompts !== null && (
                            <span className={diffPercentColor(rateStats.diff1hVs7d.prompts)}>
                              {rateStats.diff1hVs7d.prompts >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs7d.prompts * 100).toFixed(0)}% prompts
                            </span>
                          )}
                          {rateStats.diff1hVs7d.prompts !== null &&
                            rateStats.diff1hVs7d.tokens !== null && (
                            <span className="text-zinc-400 dark:text-zinc-500"> · </span>
                          )}
                          {rateStats.diff1hVs7d.tokens !== null && (
                            <span className={diffPercentColor(rateStats.diff1hVs7d.tokens)}>
                              {rateStats.diff1hVs7d.tokens >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs7d.tokens * 100).toFixed(0)}% tokens
                            </span>
                          )}
                        </div>
                      )}
                    </div>
                  )}

                  {/* Page 2: 24h breakdown (by model + token type) */}
                  {tooltipPage === 1 && (
                    <div className="space-y-2 text-sm">
                      {Object.keys(rateStats.past24hByModel).length > 0 ? (
                        <div>
                          <div className="text-[10px] font-medium uppercase text-zinc-400 dark:text-zinc-500 mb-1">
                            By model (24h)
                          </div>
                          <ul className="space-y-0.5 text-[11px] font-mono">
                            {Object.entries(rateStats.past24hByModel)
                              .sort(([, a], [, b]) => b.tokensPerHour - a.tokensPerHour)
                              .map(([model, r]) => (
                                <li key={model} className="text-zinc-700 dark:text-zinc-300 flex justify-between gap-2">
                                  <span className="truncate">{model}</span>
                                  <span className="shrink-0">{formatRate(r.promptsPerHour)} prompts · {formatNum(r.tokensPerHour)} tok</span>
                                </li>
                              ))}
                          </ul>
                        </div>
                      ) : (
                        <div className="text-xs text-zinc-400 dark:text-zinc-500">No model breakdown available</div>
                      )}
                      {(rateStats.past24hTphByTokenType.inputWithCacheWrite > 0 ||
                        rateStats.past24hTphByTokenType.inputWithoutCacheWrite > 0 ||
                        rateStats.past24hTphByTokenType.cacheRead > 0 ||
                        rateStats.past24hTphByTokenType.outputTokens > 0) && (
                        <div className="border-t border-zinc-200 pt-1.5 dark:border-zinc-700">
                          <div className="text-[10px] font-medium uppercase text-zinc-400 dark:text-zinc-500 mb-1">
                            TPH by token type (24h)
                          </div>
                          <ul className="space-y-0.5 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
                            <li>Input (w/ cache): {formatNum(rateStats.past24hTphByTokenType.inputWithCacheWrite)}/hr</li>
                            <li>Input (w/o cache): {formatNum(rateStats.past24hTphByTokenType.inputWithoutCacheWrite)}/hr</li>
                            <li>Cache read: {formatNum(rateStats.past24hTphByTokenType.cacheRead)}/hr</li>
                            <li>Output: {formatNum(rateStats.past24hTphByTokenType.outputTokens)}/hr</li>
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Page 3: 7d breakdown (by model + token type) */}
                  {tooltipPage === 2 && (
                    <div className="space-y-2 text-sm">
                      {Object.keys(rateStats.past7dByModel).length > 0 ? (
                        <div>
                          <div className="text-[10px] font-medium uppercase text-zinc-400 dark:text-zinc-500 mb-1">
                            By model (7d)
                          </div>
                          <ul className="space-y-0.5 text-[11px] font-mono">
                            {Object.entries(rateStats.past7dByModel)
                              .sort(([, a], [, b]) => b.tokensPerHour - a.tokensPerHour)
                              .map(([model, r]) => (
                                <li key={model} className="text-zinc-700 dark:text-zinc-300 flex justify-between gap-2">
                                  <span className="truncate">{model}</span>
                                  <span className="shrink-0">{formatRate(r.promptsPerHour)} prompts · {formatNum(r.tokensPerHour)} tok</span>
                                </li>
                              ))}
                          </ul>
                        </div>
                      ) : (
                        <div className="text-xs text-zinc-400 dark:text-zinc-500">No model breakdown available</div>
                      )}
                      {(rateStats.past7dTphByTokenType.inputWithCacheWrite > 0 ||
                        rateStats.past7dTphByTokenType.inputWithoutCacheWrite > 0 ||
                        rateStats.past7dTphByTokenType.cacheRead > 0 ||
                        rateStats.past7dTphByTokenType.outputTokens > 0) && (
                        <div className="border-t border-zinc-200 pt-1.5 dark:border-zinc-700">
                          <div className="text-[10px] font-medium uppercase text-zinc-400 dark:text-zinc-500 mb-1">
                            TPH by token type (7d)
                          </div>
                          <ul className="space-y-0.5 text-[11px] font-mono text-zinc-700 dark:text-zinc-300">
                            <li>Input (w/ cache): {formatNum(rateStats.past7dTphByTokenType.inputWithCacheWrite)}/hr</li>
                            <li>Input (w/o cache): {formatNum(rateStats.past7dTphByTokenType.inputWithoutCacheWrite)}/hr</li>
                            <li>Cache read: {formatNum(rateStats.past7dTphByTokenType.cacheRead)}/hr</li>
                            <li>Output: {formatNum(rateStats.past7dTphByTokenType.outputTokens)}/hr</li>
                          </ul>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Page dots */}
                  <div className="mt-2 flex justify-center gap-1.5">
                    {Array.from({ length: TOOLTIP_PAGES }, (_, i) => (
                      <button
                        key={i}
                        onClick={(e) => { e.stopPropagation(); setTooltipPage(i); }}
                        className={`h-1.5 rounded-full transition-all ${
                          tooltipPage === i
                            ? "w-4 bg-zinc-600 dark:bg-zinc-300"
                            : "w-1.5 bg-zinc-300 hover:bg-zinc-400 dark:bg-zinc-600 dark:hover:bg-zinc-500"
                        }`}
                        aria-label={`Go to page ${i + 1}`}
                      />
                    ))}
                  </div>
                </div>
              )}
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {source === "api" && (
              <div className="flex items-center gap-0.5 rounded-lg border border-zinc-200 p-0.5 dark:border-zinc-700">
                {DAY_OPTIONS.map((d) => (
                  <button
                    key={d}
                    onClick={() => setDays(d)}
                    className={`rounded px-2 py-1 text-xs font-medium transition-colors ${
                      days === d
                        ? "bg-zinc-900 text-white dark:bg-zinc-100 dark:text-zinc-900"
                        : "text-zinc-600 hover:bg-zinc-100 dark:text-zinc-400 dark:hover:bg-zinc-800"
                    }`}
                  >
                    {d === "all" ? "All time" : `${d}d`}
                  </button>
                ))}
              </div>
            )}
            <button
              onClick={() => fetchUsage()}
              disabled={loading}
              className="relative flex items-center gap-1 rounded-lg border border-zinc-200 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-100 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800 sm:text-sm"
              aria-label={loading ? "Loading" : "Refresh"}
            >
              <svg
                className={`h-3.5 w-3.5 sm:h-4 sm:w-4 ${loading ? "animate-spin" : ""}`}
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                aria-hidden
              >
                {/* Progress arc (60s TTL) - only this, no refresh icon */}
                <circle
                  cx="12"
                  cy="12"
                  r="10"
                  stroke="currentColor"
                  fill="none"
                  strokeLinecap="round"
                  strokeDasharray={2 * Math.PI * 10}
                  strokeDashoffset={2 * Math.PI * 10 * (1 - refreshProgress)}
                  transform="rotate(-90 12 12)"
                />
              </svg>
              <span className="hidden sm:inline">{loading ? "Loading…" : "Refresh"}</span>
            </button>
            <button
              type="button"
              onClick={() => setDashboardOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 sm:text-sm"
              aria-label="Open dashboard"
            >
              <svg className="h-3.5 w-3.5 sm:h-4 sm:w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
                <rect x="3" y="3" width="7" height="9" rx="1" />
                <rect x="14" y="3" width="7" height="5" rx="1" />
                <rect x="14" y="12" width="7" height="9" rx="1" />
                <rect x="3" y="16" width="7" height="5" rx="1" />
              </svg>
              Dashboard
            </button>
            <button
              onClick={() => setTableOpen(true)}
              className="flex items-center gap-1.5 rounded-lg border border-zinc-200 bg-zinc-100 px-2.5 py-1.5 text-xs font-medium text-zinc-700 transition-colors hover:bg-zinc-200 dark:border-zinc-700 dark:bg-zinc-800 dark:text-zinc-300 dark:hover:bg-zinc-700 sm:text-sm"
              aria-label="Open events table"
            >
              <svg className="h-3.5 w-3.5 sm:h-4 sm:w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden>
                <path d="M3 3h18v18H3V3zm2 2v4h4V5H5zm6 0v4h4V5h-4zm6 0v4h4V5h-4zM5 11v4h4v-4H5zm6 0v4h4v-4h-4zm6 0v4h4v-4h-4z" />
              </svg>
              Table
            </button>
          </div>
        </div>

        {eventsForChartAndTable.length > 0 && (
          <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-zinc-200 pt-2 dark:border-zinc-700">
            <div className="flex items-center gap-2 text-sm text-zinc-600 dark:text-zinc-400">
              <span className="font-medium text-zinc-700 dark:text-zinc-300">All-Time Usage</span>
              <span>{allTimePrompts.toLocaleString()} prompts · {allTimeTokens.toLocaleString()} tokens</span>
              {uniqueModels.length > 0 && (
                <span className="text-zinc-500 dark:text-zinc-500">· {uniqueModels.join(", ")}</span>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-1">
              {METRICS.map((m) => (
                <button
                  key={m.key}
                  onClick={() => setMetric(m.key)}
                  className={`rounded border px-2 py-0.5 text-xs ${
                    metric === m.key
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                      : "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                  }`}
                >
                  {m.label}
                </button>
              ))}
              <button
                onClick={() => setIsCumulative((prev) => !prev)}
                className="rounded border border-zinc-300 px-2 py-0.5 text-xs text-zinc-600 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
              >
                {isCumulative ? "Cumulative" : "Daily"}
              </button>
            </div>
            <div className="flex flex-wrap items-center gap-1">
              <button
                onClick={selectAllModels}
                className={`rounded border px-2 py-0.5 text-xs ${
                  selectedModels.size === 0
                    ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                    : "border-zinc-300 text-zinc-600 hover:bg-zinc-100 dark:border-zinc-600 dark:text-zinc-400 dark:hover:bg-zinc-800"
                }`}
              >
                All models
              </button>
              {uniqueModels.map((model) => (
                <button
                  key={model}
                  onClick={() => toggleModel(model)}
                  className={`rounded border px-2 py-0.5 text-xs ${
                    selectedModels.size === 0 || selectedModels.has(model)
                      ? "border-zinc-900 bg-zinc-900 text-white dark:border-zinc-100 dark:bg-zinc-100 dark:text-zinc-900"
                      : "border-zinc-300 text-zinc-500 hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
                  }`}
                >
                  {model}
                </button>
              ))}
            </div>
          </div>
        )}
      </header>

      {error && (
        <div className="shrink-0 border-b border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700 dark:border-red-800 dark:bg-red-950 dark:text-red-300 sm:px-4">
          <strong>Error:</strong> {error}
          {error.includes("sign in") && (
            <p className="mt-1 text-xs">
              Use Cursor while signed in, or set <code className="rounded bg-red-100 px-1 dark:bg-red-900">CURSOR_API_KEY</code> for Enterprise.
            </p>
          )}
        </div>
      )}

      {/* Main area always present so nav stays fluid; data loads in place with placeholders */}
      {loading && !fetchedAt ? (
        <MainSkeleton />
      ) : events.length > 0 ? (
        <main className="relative min-h-0 flex-1">
          <UsageAllTimeChart
            rows={chartRows}
            days={days === "all" ? undefined : days}
            isAllTime={days === "all"}
            metric={metric}
            isCumulative={isCumulative}
          />
        </main>
      ) : !error ? (
        <div className="flex flex-1 items-center justify-center text-zinc-400 dark:text-zinc-500">
          No usage events found for the selected period.
        </div>
      ) : null}

      {/* Dashboard modal — fullscreen rate stats display */}
      {dashboardOpen && (
        <div
          className="fixed inset-0 z-50 flex h-[100dvh] max-h-[100dvh] flex-col overflow-hidden bg-zinc-950"
          role="dialog"
          aria-modal="true"
          aria-labelledby="dashboard-modal-title"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-zinc-800 px-3 py-1.5">
            <h2 id="dashboard-modal-title" className="text-sm font-semibold text-zinc-50">
              Usage Dashboard
            </h2>
            <button
              onClick={() => setDashboardOpen(false)}
              className="rounded border border-zinc-700 px-2 py-1 text-xs font-medium text-zinc-300 transition-colors hover:bg-zinc-800"
              aria-label="Close dashboard"
            >
              Close <span className="ml-1 text-[10px] text-zinc-500">Esc</span>
            </button>
          </div>
          <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 sm:p-3">
            <div className="grid min-h-0 flex-1 gap-2 sm:gap-3 md:grid-cols-3">
              {/* Past 1h card */}
              <div className="relative flex min-h-0 flex-col rounded-lg border border-zinc-800 bg-zinc-900 p-3 sm:p-4">
                {(rateStats.diff1hVs24h.prompts !== null || rateStats.diff1hVs24h.tokens !== null || rateStats.diff1hVs7d.prompts !== null || rateStats.diff1hVs7d.tokens !== null) && (
                  <div className="absolute right-2 top-2 text-right text-[10px] tabular-nums">
                    {(rateStats.diff1hVs24h.prompts !== null || rateStats.diff1hVs24h.tokens !== null) && (
                      <div className="mb-1">
                        <div className="text-zinc-500">vs 24h avg</div>
                        <div className="space-y-0.5">
                          {rateStats.diff1hVs24h.prompts !== null && (
                            <div className={diffPercentColor(rateStats.diff1hVs24h.prompts)}>
                              {rateStats.diff1hVs24h.prompts >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs24h.prompts * 100).toFixed(0)}% prompts
                            </div>
                          )}
                          {rateStats.diff1hVs24h.tokens !== null && (
                            <div className={diffPercentColor(rateStats.diff1hVs24h.tokens)}>
                              {rateStats.diff1hVs24h.tokens >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs24h.tokens * 100).toFixed(0)}% tokens
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                    {(rateStats.diff1hVs7d.prompts !== null || rateStats.diff1hVs7d.tokens !== null) && (
                      <div>
                        <div className="text-zinc-500">vs 7d avg</div>
                        <div className="space-y-0.5">
                          {rateStats.diff1hVs7d.prompts !== null && (
                            <div className={diffPercentColor(rateStats.diff1hVs7d.prompts)}>
                              {rateStats.diff1hVs7d.prompts >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs7d.prompts * 100).toFixed(0)}% prompts
                            </div>
                          )}
                          {rateStats.diff1hVs7d.tokens !== null && (
                            <div className={diffPercentColor(rateStats.diff1hVs7d.tokens)}>
                              {rateStats.diff1hVs7d.tokens >= 0 ? "+" : ""}
                              {(rateStats.diff1hVs7d.tokens * 100).toFixed(0)}% tokens
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                )}
                <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">Past 1 Hour</div>
                <div className="mb-2 text-[9px] text-zinc-600">last 60 minutes</div>
                <div className="space-y-2">
                  <div>
                    <div className="text-2xl font-bold tabular-nums text-zinc-50 sm:text-3xl">
                      {formatRate(rateStats.past1h.promptsPerHour)}
                    </div>
                    <div className="text-xs text-zinc-400">prompts / hr</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold tabular-nums text-zinc-50 sm:text-3xl">
                      {formatNum(rateStats.past1h.tokensPerHour)}
                    </div>
                    <div className="text-xs text-zinc-400">tokens / hr</div>
                  </div>
                </div>
              </div>

              {/* Past 24h card — gray card and content */}
              <div className="flex min-h-0 flex-col rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 sm:p-4 text-zinc-500">
                <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">Past 24 Hours</div>
                <div className="mb-2 text-[9px] text-zinc-600">
                  {rateStats.past24h.activeHours} active hr{rateStats.past24h.activeHours !== 1 ? "s" : ""}
                </div>
                <div className="space-y-2">
                  <div>
                    <div className="text-2xl font-bold tabular-nums text-zinc-500 sm:text-3xl">
                      {formatRate(rateStats.past24h.promptsPerHour)}
                    </div>
                    <div className="text-xs text-zinc-600">prompts / hr</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold tabular-nums text-zinc-500 sm:text-3xl">
                      {formatNum(rateStats.past24h.tokensPerHour)}
                    </div>
                    <div className="text-xs text-zinc-600">tokens / hr</div>
                  </div>
                </div>
              </div>

              {/* Past 7d card — gray card and content */}
              <div className="flex min-h-0 flex-col rounded-lg border border-zinc-800 bg-zinc-900/70 p-3 sm:p-4 text-zinc-500">
                <div className="mb-0.5 text-[10px] font-semibold uppercase tracking-widest text-zinc-500">Past 7 Days</div>
                <div className="mb-2 text-[9px] text-zinc-600">
                  {rateStats.past7d.activeHours} active hr{rateStats.past7d.activeHours !== 1 ? "s" : ""}
                </div>
                <div className="space-y-2">
                  <div>
                    <div className="text-2xl font-bold tabular-nums text-zinc-500 sm:text-3xl">
                      {formatRate(rateStats.past7d.promptsPerHour)}
                    </div>
                    <div className="text-xs text-zinc-600">prompts / hr</div>
                  </div>
                  <div>
                    <div className="text-2xl font-bold tabular-nums text-zinc-500 sm:text-3xl">
                      {formatNum(rateStats.past7d.tokensPerHour)}
                    </div>
                    <div className="text-xs text-zinc-600">tokens / hr</div>
                  </div>
                </div>
              </div>
            </div>

            {/* All-time summary row */}
            <div className="shrink-0 rounded-lg border border-zinc-800 bg-zinc-900 px-3 py-2 sm:px-4 sm:py-3">
              <div className="flex flex-wrap items-center justify-center gap-6 font-mono text-zinc-100">
                <div className="text-[10px] font-semibold uppercase tracking-widest text-zinc-500">
                  {days === "all" ? "All Time" : `${days}d`}
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-bold tabular-nums sm:text-xl">{allTimePrompts.toLocaleString()}</span>
                  <span className="text-xs text-zinc-400">prompts</span>
                </div>
                <div className="flex items-baseline gap-1">
                  <span className="text-lg font-bold tabular-nums sm:text-xl">{allTimeTokens.toLocaleString()}</span>
                  <span className="text-xs text-zinc-400">tokens</span>
                </div>
                {uniqueModels.length > 0 && (
                  <div className="flex items-baseline gap-1">
                    <span className="text-lg font-bold tabular-nums sm:text-xl">{uniqueModels.length}</span>
                    <span className="text-xs text-zinc-400">model{uniqueModels.length !== 1 ? "s" : ""}</span>
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Table modal — opens immediately; data loads in place so Escape/Close always work */}
      {tableOpen && (
        <div
          className="fixed inset-0 z-50 flex flex-col bg-white dark:bg-zinc-950"
          role="dialog"
          aria-modal="true"
          aria-labelledby="table-modal-title"
        >
          <div className="flex shrink-0 items-center justify-between border-b border-zinc-200 px-3 py-2 dark:border-zinc-800 sm:px-4">
            <h2 id="table-modal-title" className="text-lg font-semibold text-zinc-900 dark:text-zinc-50">
              Usage events
            </h2>
            <button
              onClick={() => setTableOpen(false)}
              className="rounded-lg border border-zinc-200 px-3 py-1.5 text-sm font-medium text-zinc-700 transition-colors hover:bg-zinc-100 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-800"
              aria-label="Close table"
            >
              Close
            </button>
          </div>
          <div className="min-h-0 flex-1 overflow-auto p-3 sm:p-4">
            {tableRows.length === 0 ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-zinc-500 dark:text-zinc-400">
                <span className="inline-block h-6 w-6 animate-spin rounded-full border-2 border-zinc-300 border-t-zinc-600 dark:border-zinc-600 dark:border-t-zinc-400" aria-hidden />
                <span>Loading table…</span>
              </div>
            ) : (
              <UsageEventsTable rows={tableRows} />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
