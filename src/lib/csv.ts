import fs from "fs";
import path from "path";
import Papa from "papaparse";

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

export async function getUsageEvents(): Promise<UsageRow[]> {
  const csvPath = path.join(
    process.cwd(),
    "data",
    "usage-events-2026-03-03.csv"
  );
  const csvText = fs.readFileSync(csvPath, "utf-8");

  const { data } = Papa.parse<Record<string, string>>(csvText, {
    header: true,
    skipEmptyLines: true,
  });

  return data.map((row) => ({
    date: row["Date"] ?? "",
    kind: row["Kind"] ?? "",
    model: row["Model"] ?? "",
    maxMode: row["Max Mode"] ?? "",
    inputWithCacheWrite: Number(row["Input (w/ Cache Write)"]) || 0,
    inputWithoutCacheWrite: Number(row["Input (w/o Cache Write)"]) || 0,
    cacheRead: Number(row["Cache Read"]) || 0,
    outputTokens: Number(row["Output Tokens"]) || 0,
    totalTokens: Number(row["Total Tokens"]) || 0,
    cost: row["Cost"] ?? "",
  }));
}
