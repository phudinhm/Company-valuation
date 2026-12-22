import { yahooFetch } from "./yahoo";
import { fetchSecAnnual } from "./sec";
import {
  LINE_ITEMS,
  YEARS_SHOWN,
  dropStubs,
  mergeRows,
  type StatementKind,
  type StatementRow,
  type Statements,
  type StatementsResult,
} from "./statement-model";

const QUARTERS_SHOWN = 5;
const KINDS: StatementKind[] = ["income", "balance", "cashflow"];

interface TimeseriesPoint {
  asOfDate?: string;
  currencyCode?: string;
  reportedValue?: { raw?: number };
  restatedValue?: { raw?: number }; // the coded series use this one
}

type Period = "annual" | "quarterly";

// Yahoo now leaves these lines empty under their own names and serves them
// under a code instead.
const CODES: Record<string, string> = {
  TotalRevenue: "EQ2CG",
  DilutedEPS: "EQ4P8",
  BasicEPS: "EQBQ4",
  DilutedAverageShares: "EQAFC",
};
const CODE_SUFFIX: Record<Period, string> = { annual: "12M", quarterly: "3M" };
// Read only to rebuild EBITDA the way Yahoo defines it.
const EBITDA_PARTS = ["EBIT", "ReconciledDepreciation"];

const seriesNames = (period: Period, item: string) =>
  CODES[item] ? [period + item, `${CODES[item]}_${CODE_SUFFIX[period]}`] : [period + item];

function emptyStatements(): Statements {
  return { income: [], balance: [], cashflow: [] };
}

/**
 * quoteSummary's statement modules now return little beyond revenue and net
 * income, which left the tables blank. This is the endpoint Yahoo's own
 * financials page reads.
 */
async function fetchYahooStatements(symbol: string) {
  const items = [...KINDS.flatMap((k) => LINE_ITEMS[k]), ...EBITDA_PARTS];
  const types = (["annual", "quarterly"] as Period[]).flatMap((p) =>
    items.flatMap((i) => seriesNames(p, i))
  );
  const now = Math.floor(Date.now() / 1000);
  const query = new URLSearchParams({
    symbol,
    type: types.join(","),
    period1: String(now - 7 * 366 * 86400),
    period2: String(now),
  });
  const url = `https://query2.finance.yahoo.com/ws/fundamentals-timeseries/v1/finance/timeseries/${encodeURIComponent(
    symbol
  )}?${query}`;

  const out = {
    currency: null as string | null,
    annual: emptyStatements(),
    quarterly: emptyStatements(),
  };
  const res = (await yahooFetch(url, false)) ?? (await yahooFetch(url, true));
  if (!res) return out;

  let series: Record<string, unknown>[] = [];
  try {
    series = (await res.json())?.timeseries?.result ?? [];
  } catch {
    return out;
  }

  const found = new Map<string, (TimeseriesPoint | null)[]>();
  for (const entry of series) {
    const type = (entry.meta as { type?: string[] } | undefined)?.type?.[0];
    if (type && Array.isArray(entry[type])) {
      found.set(type, entry[type] as (TimeseriesPoint | null)[]);
    }
  }
  for (const period of ["annual", "quarterly"] as Period[]) {
    for (const kind of KINDS) {
      const rows = new Map<string, StatementRow>();
      const wanted = kind === "income" ? [...LINE_ITEMS.income, ...EBITDA_PARTS] : LINE_ITEMS[kind];
      for (const item of wanted) {
        const points = seriesNames(period, item).flatMap((name) => found.get(name) ?? []);
        for (const point of points) {
          const value = point?.reportedValue?.raw ?? point?.restatedValue?.raw;
          if (!point?.asOfDate || typeof value !== "number") continue;
          const row = rows.get(point.asOfDate) ?? { date: point.asOfDate, values: {} };
          row.values[item] ??= value;
          rows.set(point.asOfDate, row);
          out.currency ??= point.currencyCode ?? null;
        }
      }
      for (const { values: v } of rows.values()) {
        if (v.EBIT != null && v.ReconciledDepreciation != null)
          v.EBITDA ??= v.EBIT + v.ReconciledDepreciation;
        for (const part of EBITDA_PARTS) delete v[part];
      }
      out[period][kind] = dropStubs([...rows.values()]);
    }
  }
  return out;
}

export async function fetchStatements(
  symbol: string
): Promise<StatementsResult | null> {
  const yahoo = await fetchYahooStatements(symbol);
  const sec = await fetchSecAnnual(symbol, yahoo.currency ?? "USD");
  const sources: string[] = [];
  const has = (s: Statements | null) => s != null && KINDS.some((k) => s[k].length > 0);
  if (has(yahoo.annual) || has(yahoo.quarterly)) sources.push("Yahoo Finance");
  if (has(sec)) sources.push("SEC EDGAR");
  if (sources.length === 0) return null;

  const annual = emptyStatements();
  for (const kind of KINDS) {
    annual[kind] = mergeRows(yahoo.annual[kind], sec?.[kind] ?? []).slice(-YEARS_SHOWN);
    yahoo.quarterly[kind] = yahoo.quarterly[kind].slice(-QUARTERS_SHOWN);
  }
  return {
    currency: yahoo.currency ?? (has(sec) ? "USD" : null),
    sources,
    annual,
    quarterly: yahoo.quarterly,
  };
}
