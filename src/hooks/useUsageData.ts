"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { UsageRow } from "@/app/api/usage/route";
import { readCache, writeCache } from "@/lib/usageCache";

const REFRESH_INTERVAL_MS = 60_000;

/** When days is 1, we can request more (e.g. 7) so rate stats have data. */
export interface UseUsageDataOptions {
  /** If set and days===1, request this many days from API instead. */
  minRequestDays?: number;
}

export function useUsageData(
  days: number | "all",
  options?: UseUsageDataOptions
) {
  const [events, setEvents] = useState<UsageRow[]>([]);
  const [fetchedAt, setFetchedAt] = useState<string | null>(null);
  const [source, setSource] = useState<"api" | "csv" | null>(null);
  const [label, setLabel] = useState<string | null>(null);
  const [filename, setFilename] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const timerRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const requestDays =
    days === 1 && options?.minRequestDays != null
      ? options.minRequestDays
      : days === "all"
        ? "all"
        : days;

  const fetchUsage = useCallback(
    async (signal?: AbortSignal, backgroundRefresh = false) => {
      if (!backgroundRefresh) setLoading(true);
      if (!backgroundRefresh) setError(null);
      try {
        const res = await fetch(`/api/usage?days=${requestDays}`, {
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
        const nextSource = json.source ?? null;
        const nextLabel = json.label ?? null;
        const nextFilename = json.filename ?? null;
        setEvents(nextEvents);
        setFetchedAt(nextFetchedAt);
        setSource(nextSource);
        setLabel(nextLabel);
        setFilename(nextFilename);
        writeCache({
          events: nextEvents,
          fetchedAt: nextFetchedAt,
          source: nextSource,
          label: nextLabel,
          filename: nextFilename,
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
    [days, requestDays]
  );

  useEffect(() => {
    const cached = readCache(days);
    if (cached && cached.events.length > 0) {
      setEvents(cached.events);
      setFetchedAt(cached.fetchedAt);
      setSource(cached.source);
      setLabel(cached.label);
      setFilename(cached.filename);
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

  return {
    events,
    fetchedAt,
    source,
    label,
    filename,
    loading,
    error,
    fetchUsage,
  };
}
