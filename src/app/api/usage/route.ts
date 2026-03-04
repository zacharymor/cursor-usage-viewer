import { NextResponse } from "next/server";
import { execSync } from "child_process";
import fs from "fs";
import path from "path";
import os from "os";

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

// ─── Token extraction from Cursor's local SQLite ─────────────────────────────

function getCursorSessionToken(): string | null {
  try {
    const dbPath = path.join(
      os.homedir(),
      "Library",
      "Application Support",
      "Cursor",
      "User",
      "globalStorage",
      "state.vscdb"
    );
    if (!fs.existsSync(dbPath)) return null;

    // Copy first to avoid WAL contention with the running IDE
    const tmp = path.join(os.tmpdir(), `cursor_state_${Date.now()}.db`);
    fs.copyFileSync(dbPath, tmp);

    const token = execSync(
      `sqlite3 "${tmp}" "SELECT value FROM ItemTable WHERE key='cursorAuth/accessToken';"`,
      { timeout: 5000, encoding: "utf-8" }
    ).trim();

    try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    return token || null;
  } catch {
    return null;
  }
}

// ─── Connect-RPC (Cursor internal gRPC) ──────────────────────────────────────

interface ConnectUsageEvent {
  timestamp: string;
  model: string;
  kind: string;
  requestsCosts?: number;
  usageBasedCosts?: string;
  isTokenBasedCall?: boolean;
  isChargeable?: boolean;
  isHeadless?: boolean;
  owningUser?: string;
  cursorTokenFee?: number;
  tokenUsage?: {
    inputTokens: number;
    outputTokens: number;
    cacheWriteTokens: number;
    cacheReadTokens: number;
    totalCents: number;
  };
}

interface ConnectResponse {
  totalUsageEventsCount: number;
  usageEventsDisplay: ConnectUsageEvent[];
}

function formatKind(raw: string): string {
  // "USAGE_EVENT_KIND_INCLUDED_IN_PRO_PLUS" → "Included in Pro Plus"
  return raw
    .replace(/^USAGE_EVENT_KIND_/, "")
    .replace(/_/g, " ")
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

function mapConnectEvent(event: ConnectUsageEvent): UsageRow {
  const date = new Date(Number(event.timestamp)).toISOString();
  const cacheWrite = event.tokenUsage?.cacheWriteTokens ?? 0;
  const inputTokens = event.tokenUsage?.inputTokens ?? 0;
  const cacheRead = event.tokenUsage?.cacheReadTokens ?? 0;
  const outputTokens = event.tokenUsage?.outputTokens ?? 0;
  const totalTokens = cacheWrite + inputTokens + cacheRead + outputTokens;

  let cost: string;
  if (event.isTokenBasedCall && event.tokenUsage) {
    const cents = event.tokenUsage.totalCents + (event.cursorTokenFee ?? 0);
    cost = `$${(cents / 100).toFixed(6)}`;
  } else {
    cost = "Included";
  }

  return {
    date,
    kind: formatKind(event.kind),
    model: event.model,
    maxMode: "No",
    inputWithCacheWrite: cacheWrite,
    inputWithoutCacheWrite: inputTokens,
    cacheRead,
    outputTokens,
    totalTokens,
    cost,
  };
}

const API_TIMEOUT_MS = 30000;

// ─── Server-side caching ─────────────────────────────────────────────────────

const CACHE_TTL_MS = 55_000; // Serve from cache within this window (client polls every 60s)

interface CachedResponse {
  events: UsageRow[];
  fetchedAt: string;
  source: string;
  label: string;
  ts: number;
}

const responseCache = new Map<string, CachedResponse>();
const revalidating = new Set<string>();

let cachedSessionToken: { token: string | null; ts: number } | null = null;
const TOKEN_CACHE_TTL_MS = 120_000;

function getCachedSessionToken(): string | null {
  if (cachedSessionToken && Date.now() - cachedSessionToken.ts < TOKEN_CACHE_TTL_MS) {
    return cachedSessionToken.token;
  }
  const token = getCursorSessionToken();
  cachedSessionToken = { token, ts: Date.now() };
  return token;
}

async function fetchFromConnectRpc(
  token: string,
  startDate: number,
  endDate: number,
  signal?: AbortSignal
): Promise<UsageRow[]> {
  const PAGE_SIZE = 500;
  let page = 1;
  let totalCount = Infinity;
  const allEvents: UsageRow[] = [];

  while (allEvents.length < totalCount) {
    const res = await fetch(
      "https://api2.cursor.sh/aiserver.v1.DashboardService/GetFilteredUsageEvents",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          page,
          pageSize: PAGE_SIZE,
          startDate: String(startDate),
          endDate: String(endDate),
        }),
        cache: "no-store",
        signal,
      }
    );

    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Cursor API ${res.status}: ${body}`);
    }

    const data: ConnectResponse = await res.json();
    totalCount = data.totalUsageEventsCount;

    const batch = data.usageEventsDisplay ?? [];
    allEvents.push(...batch.map(mapConnectEvent));

    if (batch.length < PAGE_SIZE) break;
    page++;
  }

  return allEvents;
}

// ─── Admin API (Enterprise key_ prefix) ──────────────────────────────────────

interface AdminUsageEvent {
  timestamp: string;
  model: string;
  kind: string;
  maxMode: boolean;
  requestsCosts: number;
  isTokenBasedCall: boolean;
  isChargeable: boolean;
  isHeadless: boolean;
  isFreeBugbot: boolean;
  cursorTokenFee?: number;
  chargedCents?: number; // total charged (model + cursor fee); use for display per Cursor docs
  tokenUsage?: {
    inputTokens: number;
    outputTokens: number;
    cacheWriteTokens: number;
    cacheReadTokens: number;
    totalCents: number;
  };
}

interface AdminApiResponse {
  totalUsageEventsCount: number;
  pagination: { numPages: number; currentPage?: number; pageSize?: number };
  usageEvents: AdminUsageEvent[];
}

function mapAdminEvent(event: AdminUsageEvent): UsageRow {
  const date = new Date(Number(event.timestamp)).toISOString();
  const cacheWrite = event.tokenUsage?.cacheWriteTokens ?? 0;
  const inputTokens = event.tokenUsage?.inputTokens ?? 0;
  const cacheRead = event.tokenUsage?.cacheReadTokens ?? 0;
  const outputTokens = event.tokenUsage?.outputTokens ?? 0;
  const totalTokens = cacheWrite + inputTokens + cacheRead + outputTokens;
  let cost: string;
  if (typeof event.chargedCents === "number") {
    cost = `$${(event.chargedCents / 100).toFixed(6)}`;
  } else if (event.isTokenBasedCall && event.tokenUsage) {
    const cents = event.tokenUsage.totalCents + (event.cursorTokenFee ?? 0);
    cost = `$${(cents / 100).toFixed(6)}`;
  } else {
    cost = "Included";
  }
  return {
    date,
    kind: event.kind,
    model: event.model,
    maxMode: event.maxMode ? "Yes" : "No",
    inputWithCacheWrite: cacheWrite,
    inputWithoutCacheWrite: inputTokens,
    cacheRead,
    outputTokens,
    totalTokens,
    cost,
  };
}

async function fetchFromAdminApi(
  apiKey: string,
  startDate: number,
  endDate: number,
  signal?: AbortSignal
): Promise<UsageRow[]> {
  const auth = Buffer.from(`${apiKey}:`).toString("base64");
  const headers = {
    Authorization: `Basic ${auth}`,
    "Content-Type": "application/json",
  };
  const PAGE_SIZE = 500;
  let page = 1;
  let totalPages = 1;
  const allEvents: UsageRow[] = [];

  do {
    const res = await fetch(
      "https://api.cursor.com/teams/filtered-usage-events",
      {
        method: "POST",
        headers,
        body: JSON.stringify({ startDate, endDate, page, pageSize: PAGE_SIZE }),
        cache: "no-store",
        signal,
      }
    );
    if (!res.ok) {
      const body = await res.text();
      throw new Error(`Admin API ${res.status}: ${body}`);
    }
    const data: AdminApiResponse = await res.json();
    totalPages = data.pagination?.numPages ?? 1;
    allEvents.push(...(data.usageEvents ?? []).map(mapAdminEvent));
    page++;
  } while (page <= totalPages);

  return allEvents;
}

// ─── Route ────────────────────────────────────────────────────────────────────

async function fetchFresh(daysParam: string | null): Promise<CachedResponse | null> {
  const isAllTime = daysParam === "all";
  const days = isAllTime ? null : Math.min(Number(daysParam) || 30, 30);
  const endDate = Date.now();
  const startDate = isAllTime ? 0 : endDate - days! * 24 * 60 * 60 * 1000;

  const timeoutController = new AbortController();
  const timeoutId = setTimeout(() => timeoutController.abort(), API_TIMEOUT_MS);
  const signal = timeoutController.signal;

  try {
    const apiKey = process.env.CURSOR_API_KEY?.trim();

    const attempts: { token: string; method: "connect" | "admin"; label: string }[] = [];

    if (apiKey?.startsWith("crsr_")) {
      attempts.push({ token: apiKey, method: "connect", label: "env crsr_ token" });
    } else if (apiKey?.startsWith("key_")) {
      attempts.push({ token: apiKey, method: "admin", label: "env key_ admin key" });
    }

    const sessionToken = getCachedSessionToken();
    if (sessionToken && sessionToken !== apiKey) {
      attempts.push({ token: sessionToken, method: "connect", label: "Cursor session" });
    }

    for (const attempt of attempts) {
      try {
        const events = attempt.method === "admin"
          ? await fetchFromAdminApi(attempt.token, startDate, endDate, signal)
          : await fetchFromConnectRpc(attempt.token, startDate, endDate, signal);
        clearTimeout(timeoutId);
        return {
          events,
          fetchedAt: new Date().toISOString(),
          source: "api",
          label: attempt.label,
          ts: Date.now(),
        };
      } catch (err) {
        if ((err as Error).name === "AbortError") break;
      }
    }
  } finally {
    clearTimeout(timeoutId);
  }
  return null;
}

function revalidateInBackground(cacheKey: string, daysParam: string | null) {
  if (revalidating.has(cacheKey)) return;
  revalidating.add(cacheKey);
  fetchFresh(daysParam)
    .then((result) => {
      if (result) responseCache.set(cacheKey, result);
    })
    .catch(() => {})
    .finally(() => revalidating.delete(cacheKey));
}

export async function GET(request: Request) {
  const { searchParams } = new URL(request.url);
  const daysParam = searchParams.get("days");
  const cacheKey = `days=${daysParam ?? "30"}`;
  const cached = responseCache.get(cacheKey);

  if (cached) {
    const age = Date.now() - cached.ts;
    if (age > CACHE_TTL_MS) {
      revalidateInBackground(cacheKey, daysParam);
    }
    return NextResponse.json({
      events: cached.events,
      fetchedAt: cached.fetchedAt,
      source: cached.source,
      label: cached.label,
    });
  }

  const result = await fetchFresh(daysParam);
  if (result) {
    responseCache.set(cacheKey, result);
    return NextResponse.json({
      events: result.events,
      fetchedAt: result.fetchedAt,
      source: result.source,
      label: result.label,
    });
  }

  return NextResponse.json(
    {
      error:
        "Could not load usage: sign in to Cursor (or set CURSOR_API_KEY for Enterprise). Live API only.",
    },
    { status: 401 }
  );
}
