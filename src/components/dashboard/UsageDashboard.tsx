"use client";

import type { RateStatsWithBreakdown } from "@/components/HourlyRateOverlay";
import { RateStatsCard } from "./RateStatsCard";
import { AllTimeSummaryBar } from "./AllTimeSummaryBar";

interface UsageDashboardProps {
  rateStats: RateStatsWithBreakdown;
  periodLabel: string;
  allTimePrompts: number;
  allTimeTokens: number;
  uniqueModels: string[];
}

export function UsageDashboard({
  rateStats,
  periodLabel,
  allTimePrompts,
  allTimeTokens,
  uniqueModels,
}: UsageDashboardProps) {
  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2 p-2 sm:p-3">
      <div className="grid min-h-0 flex-1 gap-2 sm:gap-3 md:grid-cols-3">
        <RateStatsCard
          title="Past 1 Hour"
          subtitle="last 60 minutes"
          promptsPerHour={rateStats.past1h.promptsPerHour}
          tokensPerHour={rateStats.past1h.tokensPerHour}
          diffVs24h={rateStats.diff1hVs24h}
          diffVs7d={rateStats.diff1hVs7d}
        />
        <RateStatsCard
          title="Past 24 Hours"
          subtitle={`${rateStats.past24h.activeHours} active hr${rateStats.past24h.activeHours !== 1 ? "s" : ""}`}
          promptsPerHour={rateStats.past24h.promptsPerHour}
          tokensPerHour={rateStats.past24h.tokensPerHour}
        />
        <RateStatsCard
          title="Past 7 Days"
          subtitle={`${rateStats.past7d.activeHours} active hr${rateStats.past7d.activeHours !== 1 ? "s" : ""}`}
          promptsPerHour={rateStats.past7d.promptsPerHour}
          tokensPerHour={rateStats.past7d.tokensPerHour}
        />
      </div>

      <AllTimeSummaryBar
        periodLabel={periodLabel}
        prompts={allTimePrompts}
        tokens={allTimeTokens}
        modelCount={uniqueModels.length}
      />
    </div>
  );
}
