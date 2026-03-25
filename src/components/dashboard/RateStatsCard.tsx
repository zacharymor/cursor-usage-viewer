"use client";

import { formatNum, formatRate } from "@/components/HourlyRateOverlay";

export interface DiffItem {
  prompts: number | null;
  tokens: number | null;
}

interface RateStatsCardProps {
  title: string;
  subtitle: string;
  promptsPerHour: number;
  tokensPerHour: number;
  /** Optional: vs 24h avg (e.g. for Past 1h card) */
  diffVs24h?: DiffItem | null;
  /** Optional: vs 7d avg (e.g. for Past 1h card) */
  diffVs7d?: DiffItem | null;
}

export function RateStatsCard({
  title,
  subtitle,
  promptsPerHour,
  tokensPerHour,
  diffVs24h,
  diffVs7d,
}: RateStatsCardProps) {
  const hasDiffs =
    (diffVs24h && (diffVs24h.prompts !== null || diffVs24h.tokens !== null)) ||
    (diffVs7d && (diffVs7d.prompts !== null || diffVs7d.tokens !== null));

  return (
    <div className="relative flex min-h-0 flex-col rounded-lg border border-zinc-800 bg-zinc-900 p-3 sm:p-4">
      {hasDiffs && (
        <div className="absolute right-2 top-2 text-right text-[10px] tabular-nums">
          {diffVs24h && (diffVs24h.prompts !== null || diffVs24h.tokens !== null) && (
            <div className="mb-1">
              <div className="text-zinc-500">vs 24h avg</div>
              <div className="space-y-0.5">
                {diffVs24h.prompts !== null && (
                  <div
                    className={
                      diffVs24h.prompts >= 0 ? "text-emerald-400" : "text-rose-400"
                    }
                  >
                    {diffVs24h.prompts >= 0 ? "+" : ""}
                    {(diffVs24h.prompts * 100).toFixed(0)}% prompts
                  </div>
                )}
                {diffVs24h.tokens !== null && (
                  <div
                    className={
                      diffVs24h.tokens >= 0 ? "text-emerald-400" : "text-rose-400"
                    }
                  >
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
                  <div
                    className={
                      diffVs7d.prompts >= 0 ? "text-emerald-400" : "text-rose-400"
                    }
                  >
                    {diffVs7d.prompts >= 0 ? "+" : ""}
                    {(diffVs7d.prompts * 100).toFixed(0)}% prompts
                  </div>
                )}
                {diffVs7d.tokens !== null && (
                  <div
                    className={
                      diffVs7d.tokens >= 0 ? "text-emerald-400" : "text-rose-400"
                    }
                  >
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
      <div className="mb-2 text-[9px] text-zinc-600">{subtitle}</div>
      <div className="space-y-2">
        <div>
          <div className="text-2xl font-bold tabular-nums text-zinc-50 sm:text-3xl">
            {formatRate(promptsPerHour)}
          </div>
          <div className="text-xs text-zinc-400">prompts / hr</div>
        </div>
        <div>
          <div className="text-2xl font-bold tabular-nums text-zinc-50 sm:text-3xl">
            {formatNum(tokensPerHour)}
          </div>
          <div className="text-xs text-zinc-400">tokens / hr</div>
        </div>
      </div>
    </div>
  );
}
