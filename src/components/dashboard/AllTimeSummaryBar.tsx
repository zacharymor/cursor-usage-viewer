"use client";

interface AllTimeSummaryBarProps {
  periodLabel: string;
  prompts: number;
  tokens: number;
  modelCount: number;
}

export function AllTimeSummaryBar({
  periodLabel,
  prompts,
  tokens,
  modelCount,
}: AllTimeSummaryBarProps) {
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
