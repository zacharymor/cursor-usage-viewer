"use client";

import { useState, useMemo, useDeferredValue } from "react";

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

type SortKey = keyof UsageRow;
type SortDir = "asc" | "desc";

const PAGE_SIZE = 10;

const COLUMNS: { key: SortKey; label: string }[] = [
  { key: "date", label: "Date" },
  { key: "kind", label: "Kind" },
  { key: "model", label: "Model" },
  { key: "maxMode", label: "Max Mode" },
  { key: "inputWithCacheWrite", label: "Input (w/ Cache Write)" },
  { key: "inputWithoutCacheWrite", label: "Input (w/o Cache Write)" },
  { key: "cacheRead", label: "Cache Read" },
  { key: "outputTokens", label: "Output Tokens" },
  { key: "totalTokens", label: "Total Tokens" },
  { key: "cost", label: "Cost" },
];

function formatNumber(n: number): string {
  return n.toLocaleString("en-US");
}

function formatDate(iso: string): string {
  if (!iso) return "";
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  const month = d.toLocaleString("en-US", { month: "short" });
  const day = d.getDate();
  const year = d.getFullYear();
  const hour12 = d.getHours() % 12 || 12;
  const min = d.getMinutes().toString().padStart(2, "0");
  const sec = d.getSeconds().toString().padStart(2, "0");
  const ampm = d.getHours() >= 12 ? "PM" : "AM";
  return `${month} ${day}, ${year}, ${hour12}:${min}:${sec} ${ampm}`;
}

function cellValue(row: UsageRow, key: SortKey): string {
  const val = row[key];
  if (key === "date") return formatDate(val as string);
  if (typeof val === "number") return formatNumber(val);
  return String(val);
}

export default function UsageEventsTable({ rows }: { rows: UsageRow[] }) {
  const [page, setPage] = useState(0);
  const [sortKey, setSortKey] = useState<SortKey>("date");
  const [sortDir, setSortDir] = useState<SortDir>("desc");
  const deferredRows = useDeferredValue(rows);

  const sorted = useMemo(() => {
    const copy = [...deferredRows];
    copy.sort((a, b) => {
      const av = a[sortKey];
      const bv = b[sortKey];
      let cmp = 0;
      if (typeof av === "number" && typeof bv === "number") {
        cmp = av - bv;
      } else {
        cmp = String(av).localeCompare(String(bv));
      }
      return sortDir === "asc" ? cmp : -cmp;
    });
    return copy;
  }, [deferredRows, sortKey, sortDir]);

  const totalPages = Math.ceil(sorted.length / PAGE_SIZE);
  const pageRows = sorted.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const rangeStart = page * PAGE_SIZE + 1;
  const rangeEnd = Math.min((page + 1) * PAGE_SIZE, sorted.length);

  function handleSort(key: SortKey) {
    if (key === sortKey) {
      setSortDir((d) => (d === "asc" ? "desc" : "asc"));
    } else {
      setSortKey(key);
      setSortDir("asc");
    }
    setPage(0);
  }

  return (
    <div className="flex min-h-0 w-full flex-col">
      <div className="mb-2 flex items-center justify-between text-sm text-zinc-500 dark:text-zinc-400">
        <span>
          Showing {rangeStart}&ndash;{rangeEnd} of{" "}
          {sorted.length.toLocaleString()} rows
        </span>
        <span>
          Page {page + 1} of {totalPages}
        </span>
      </div>

      <div className="min-h-0 overflow-x-auto rounded-lg border border-zinc-200 dark:border-zinc-700">
        <table className="min-w-full text-sm">
          <thead className="sticky top-0 bg-zinc-100 dark:bg-zinc-800">
            <tr>
              {COLUMNS.map((col) => (
                <th
                  key={col.key}
                  onClick={() => handleSort(col.key)}
                  className="cursor-pointer select-none whitespace-nowrap px-4 py-3 text-left font-semibold text-zinc-700 hover:text-zinc-900 dark:text-zinc-300 dark:hover:text-zinc-100"
                >
                  {col.label}
                  {sortKey === col.key && (
                    <span className="ml-1">
                      {sortDir === "asc" ? "▲" : "▼"}
                    </span>
                  )}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, i) => (
              <tr
                key={i}
                className={
                  i % 2 === 0
                    ? "bg-white dark:bg-zinc-900"
                    : "bg-zinc-50 dark:bg-zinc-800/50"
                }
              >
                {COLUMNS.map((col) => (
                  <td
                    key={col.key}
                    className="whitespace-nowrap px-4 py-2 text-zinc-800 dark:text-zinc-200"
                  >
                    {cellValue(row, col.key)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="mt-3 shrink-0 flex items-center justify-center gap-2">
        <button
          onClick={() => setPage(0)}
          disabled={page === 0}
          className="rounded border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40 hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
        >
          First
        </button>
        <button
          onClick={() => setPage((p) => Math.max(0, p - 1))}
          disabled={page === 0}
          className="rounded border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40 hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
        >
          Previous
        </button>
        <span className="mx-2 text-sm text-zinc-600 dark:text-zinc-400">
          {page + 1} / {totalPages}
        </span>
        <button
          onClick={() => setPage((p) => Math.min(totalPages - 1, p + 1))}
          disabled={page >= totalPages - 1}
          className="rounded border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40 hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
        >
          Next
        </button>
        <button
          onClick={() => setPage(totalPages - 1)}
          disabled={page >= totalPages - 1}
          className="rounded border border-zinc-300 px-3 py-1 text-sm disabled:opacity-40 hover:bg-zinc-100 dark:border-zinc-600 dark:hover:bg-zinc-800"
        >
          Last
        </button>
      </div>
    </div>
  );
}
