"use client";

import { useMemo } from "react";
import {
  Area,
  AreaChart,
  Brush,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";

interface UsageRow {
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

export type MetricKey =
  | "totalTokens"
  | "outputTokens"
  | "inputWithoutCacheWrite"
  | "cacheRead";

export const METRICS: { key: MetricKey; label: string }[] = [
  { key: "totalTokens", label: "Total Tokens" },
  { key: "outputTokens", label: "Output Tokens" },
  {
    key: "inputWithoutCacheWrite",
    label: "Input (w/o Cache Write)",
  },
  { key: "cacheRead", label: "Cache Read" },
];

/** Distinct colors for stacking by model (colorblind-friendly palette) */
const MODEL_COLORS = [
  "#2563eb", "#16a34a", "#7c3aed", "#ea580c", "#0891b2", "#dc2626",
  "#65a30d", "#9333ea", "#c2410c", "#0d9488",
];

function formatCompact(value: number): string {
  return new Intl.NumberFormat("en-US", { notation: "compact" }).format(value);
}

function formatFull(value: number): string {
  return value.toLocaleString("en-US");
}

function getDayKey(isoDate: string): string {
  if (!isoDate) return "";
  return isoDate.slice(0, 10);
}

function getHourKey(isoDate: string): string {
  if (!isoDate) return "";
  return isoDate.slice(0, 13);
}

/** Sanitize model key for use as dataKey (no spaces/special chars) */
function modelDataKey(model: string): string {
  return `model_${model.replace(/\s+/g, "_").replace(/[^a-zA-Z0-9_-]/g, "")}`;
}

type TimeScale = "prompt" | "hour" | "day";

export default function UsageAllTimeChart({
  rows,
  days = 30,
  isAllTime = false,
  metric = "totalTokens",
  isCumulative = true,
}: {
  rows: UsageRow[];
  days?: number;
  isAllTime?: boolean;
  metric?: MetricKey;
  isCumulative?: boolean;
}) {

  const timeScale: TimeScale =
    (days ?? 30) <= 1 ? "prompt" : (days ?? 30) <= 7 ? "hour" : "day";

  const { chartData, models, modelColors, xKey, xLabel, promptTicks, hourlyTicks, hourlyTickLabels } = useMemo(() => {
    const modelSet = new Set<string>();

    if (timeScale === "prompt") {
      const sorted = [...rows].sort(
        (a, b) => new Date(a.date).getTime() - new Date(b.date).getTime()
      );
      sorted.forEach((r) => modelSet.add(r.model || "unknown"));
      const modelList = [...modelSet].sort();
      const modelColorsMap: Record<string, string> = {};
      modelList.forEach((m, i) => {
        modelColorsMap[m] = MODEL_COLORS[i % MODEL_COLORS.length];
      });
      const rawSeries: Record<string, string | number>[] = sorted.map(
        (row, i) => {
          const m = row.model || "unknown";
          const d = new Date(row.date);
          const point: Record<string, string | number> = {
            promptIndex: i + 1,
            label: String(i + 1),
            day: getDayKey(row.date),
            hourKey: getHourKey(row.date),
            time: d.toLocaleTimeString("en-US", {
              hour: "numeric",
              minute: "2-digit",
              hour12: true,
            }),
          };
          for (const model of modelList) {
            point[modelDataKey(model)] =
              model === m ? (row[metric] as number) : 0;
          }
          return point;
        }
      );
      const n = rawSeries.length;
      const promptTicks: number[] = [];
      for (let i = 10; i <= n; i += 10) promptTicks.push(i);
      if (n > 0 && (promptTicks.length === 0 || promptTicks[promptTicks.length - 1] !== n)) {
        promptTicks.push(n);
      }
      const hourlyTicks: number[] = [];
      const hourlyTickLabels: string[] = [];
      let lastHour = "";
      rawSeries.forEach((point) => {
        const h = String(point.hourKey ?? "");
        if (h && h !== lastHour) {
          lastHour = h;
          hourlyTicks.push(point.promptIndex as number);
          hourlyTickLabels.push(point.time as string);
        }
      });
      const base = {
        models: modelList,
        modelColors: modelColorsMap,
        xKey: "promptIndex" as const,
        xLabel: "Prompt",
        promptTicks,
        hourlyTicks,
        hourlyTickLabels,
      };
      if (!isCumulative) {
        return { chartData: rawSeries, ...base };
      }
      const running: Record<string, number> = {};
      modelList.forEach((m) => (running[m] = 0));
      const cumulative = rawSeries.map((point) => {
        const next: Record<string, string | number> = {
          promptIndex: point.promptIndex,
          label: point.label,
          day: point.day,
          hourKey: point.hourKey,
          time: point.time,
        };
        for (const m of modelList) {
          const key = modelDataKey(m);
          running[m] += (point[key] as number) || 0;
          next[key] = running[m];
        }
        return next;
      });
      return { chartData: cumulative, ...base };
    }

    const bucketKey =
      timeScale === "hour" ? getHourKey : getDayKey;
    const byBucketAndModel = new Map<
      string,
      Record<string, { totalTokens: number; outputTokens: number; inputWithoutCacheWrite: number; cacheRead: number }>
    >();

    for (const row of rows) {
      const key = bucketKey(row.date);
      if (!key) continue;
      modelSet.add(row.model || "unknown");
      let bucketData = byBucketAndModel.get(key);
      if (!bucketData) {
        bucketData = {};
        byBucketAndModel.set(key, bucketData);
      }
      const m = row.model || "unknown";
      if (!bucketData[m]) {
        bucketData[m] = {
          totalTokens: 0,
          outputTokens: 0,
          inputWithoutCacheWrite: 0,
          cacheRead: 0,
        };
      }
      bucketData[m].totalTokens += row.totalTokens;
      bucketData[m].outputTokens += row.outputTokens;
      bucketData[m].inputWithoutCacheWrite += row.inputWithoutCacheWrite;
      bucketData[m].cacheRead += row.cacheRead;
    }

    const modelList = [...modelSet].sort();
    const modelColorsMap: Record<string, string> = {};
    modelList.forEach((m, i) => {
      modelColorsMap[m] = MODEL_COLORS[i % MODEL_COLORS.length];
    });

    const sortedBuckets = [...byBucketAndModel.keys()].sort(
      (a, b) => new Date(a).getTime() - new Date(b).getTime()
    );

    const rawSeries = sortedBuckets.map((bucket) => {
      const bucketData = byBucketAndModel.get(bucket)!;
      const point: Record<string, string | number> = { day: bucket };
      for (const m of modelList) {
        const vals = bucketData[m];
        const v = vals ? vals[metric] : 0;
        point[modelDataKey(m)] = v;
      }
      return point;
    });

    const baseBucket = {
      models: modelList,
      modelColors: modelColorsMap,
      xKey: "day" as const,
      xLabel: timeScale === "hour" ? "Hour" : "Day",
      promptTicks: [] as number[],
      hourlyTicks: [] as number[],
      hourlyTickLabels: [] as string[],
    };
    if (!isCumulative) {
      return { chartData: rawSeries, ...baseBucket };
    }

    const running: Record<string, number> = {};
    modelList.forEach((m) => (running[m] = 0));
    const cumulative = rawSeries.map((point) => {
      const next: Record<string, string | number> = { day: point.day };
      for (const m of modelList) {
        const key = modelDataKey(m);
        running[m] += (point[key] as number) || 0;
        next[key] = running[m];
      }
      return next;
    });

    return { chartData: cumulative, ...baseBucket };
  }, [rows, metric, isCumulative, timeScale]);

  const grandTotal = useMemo(() => {
    return rows.reduce((sum, row) => sum + row.totalTokens, 0);
  }, [rows]);

  if (chartData.length === 0) {
    return null;
  }

  return (
    <section className="flex h-full w-full flex-col">
      <div className="min-h-0 flex-1 w-full">
        <ResponsiveContainer width="100%" height="100%">
          <AreaChart data={chartData}>
            <CartesianGrid strokeDasharray="3 3" />
            {timeScale === "prompt" ? (
              <>
                <XAxis
                  dataKey={xKey}
                  orientation="bottom"
                  tick={{ fontSize: 11 }}
                  ticks={hourlyTicks}
                  tickFormatter={(val: number) => {
                    const i = hourlyTicks.indexOf(val);
                    return i >= 0 ? hourlyTickLabels[i] : "";
                  }}
                />
                <XAxis
                  dataKey={xKey}
                  orientation="bottom"
                  tick={{ fontSize: 12 }}
                  ticks={promptTicks}
                  tickFormatter={(val: number) => String(val)}
                />
              </>
            ) : (
              <XAxis
                dataKey={xKey}
                tick={{ fontSize: 12 }}
                minTickGap={
                  timeScale === "hour" ? 16 : 28
                }
                tickFormatter={
                  timeScale === "hour"
                    ? (hourKey: string) => {
                        const d = new Date(hourKey);
                        return isNaN(d.getTime())
                          ? hourKey
                          : d.toLocaleDateString("en-US", {
                              month: "short",
                              day: "numeric",
                              hour: "numeric",
                              hour12: true,
                            });
                      }
                    : undefined
                }
              />
            )}
            <YAxis tickFormatter={formatCompact} tick={{ fontSize: 12 }} />
            <Tooltip
              formatter={(value) => formatFull(Number(value) || 0)}
              labelFormatter={(label, payload) => {
                if (timeScale === "prompt" && payload?.[0]?.payload?.time) {
                  return `Prompt ${label} · ${payload[0].payload.time}`;
                }
                if (timeScale === "hour") {
                  const d = new Date(label);
                  return isNaN(d.getTime())
                    ? String(label)
                    : d.toLocaleString("en-US", {
                        month: "short",
                        day: "numeric",
                        hour: "numeric",
                        minute: "2-digit",
                        hour12: true,
                      });
                }
                return `Date: ${label}`;
              }}
              contentStyle={{ maxHeight: 320, overflow: "auto" }}
            />
            {models.map((model) => (
              <Area
                key={model}
                type="monotone"
                dataKey={modelDataKey(model)}
                name={model}
                stackId="1"
                stroke={modelColors[model]}
                fill={modelColors[model]}
                fillOpacity={0.5}
                strokeWidth={1}
                isAnimationActive={false}
              />
            ))}
            <Legend />
            {isAllTime && chartData.length > 20 && (
              <Brush
                dataKey={xKey}
                height={24}
                travellerWidth={10}
                tickFormatter={
                  timeScale === "hour"
                    ? (hourKey: string) => {
                        const d = new Date(hourKey);
                        return isNaN(d.getTime())
                          ? hourKey
                          : d.toLocaleTimeString("en-US", {
                              hour: "numeric",
                              hour12: true,
                            });
                      }
                    : undefined
                }
              />
            )}
          </AreaChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
