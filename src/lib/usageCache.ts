import type { UsageRow } from "@/app/api/usage/route";

export interface CachedUsage {
  events: UsageRow[];
  fetchedAt: string | null;
  source: "api" | "csv" | null;
  label: string | null;
  filename: string | null;
  days: number | "all";
}

const CACHE_KEY_PREFIX = "cursor-usage-cache";

export function getCacheKey(days: number | "all") {
  return `${CACHE_KEY_PREFIX}-${days}`;
}

export function readCache(days: number | "all"): CachedUsage | null {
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

export function writeCache(payload: CachedUsage) {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(getCacheKey(payload.days), JSON.stringify(payload));
  } catch {
    // ignore quota / private mode
  }
}
