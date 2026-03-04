"use client";

export interface UsageRow {
  date: string;
  totalTokens: number;
}

/** Rows that may include model and token-type fields for breakdown stats. */
export interface UsageRowWithBreakdown extends UsageRow {
  model?: string;
  inputWithCacheWrite?: number;
  inputWithoutCacheWrite?: number;
  cacheRead?: number;
  outputTokens?: number;
}

export type TphByTokenType = {
  inputWithCacheWrite: number;
  inputWithoutCacheWrite: number;
  cacheRead: number;
  outputTokens: number;
};

export type ByModelRates = Record<string, { promptsPerHour: number; tokensPerHour: number }>;

const MS_PER_HOUR = 60 * 60 * 1000;
const HOURS_1 = 1;
const HOURS_24 = 24;
const DAYS_7 = 7;

function getHourKey(isoDate: string): string {
  if (!isoDate) return "";
  return isoDate.slice(0, 13);
}

/** Past 1h: raw totals in last 60 min (no active-hours filter). */
function computePast1h(
  rows: UsageRow[]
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

function computeRates(
  rows: UsageRow[],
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

export type RateStats = {
  past1h: { promptsPerHour: number; tokensPerHour: number; hasData: boolean };
  past24h: { promptsPerHour: number; tokensPerHour: number; activeHours: number };
  past7d: { promptsPerHour: number; tokensPerHour: number; activeHours: number };
  /** 1h vs 24h avg: (past1h - past24h) / past24h */
  diff1hVs24h: { prompts: number | null; tokens: number | null };
  /** 1h vs 7d avg: (past1h - past7d) / past7d */
  diff1hVs7d: { prompts: number | null; tokens: number | null };
  /** 24h vs 7d avg: (past24h - past7d) / past7d */
  diff24hVs7d: { prompts: number | null; tokens: number | null };
};

export function computeRateStats(rows: UsageRow[]): RateStats {
  const past1h = computePast1h(rows);
  const past24h = computeRates(rows, HOURS_24 * MS_PER_HOUR);
  const past7d = computeRates(rows, DAYS_7 * 24 * MS_PER_HOUR);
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
  return { past1h, past24h, past7d, diff1hVs24h, diff1hVs7d, diff24hVs7d };
}

function computeRatesWithBreakdown(
  rows: UsageRowWithBreakdown[],
  windowMs: number
): {
  byModel: ByModelRates;
  tphByTokenType: TphByTokenType;
} {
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

export function computeRateStatsWithBreakdown(
  rows: UsageRowWithBreakdown[]
): RateStatsWithBreakdown {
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
