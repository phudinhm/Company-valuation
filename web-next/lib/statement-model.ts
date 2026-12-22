// Shared by the server that builds statements and the table that shows them.

export interface StatementRow {
  date: string;
  values: Record<string, number | null>;
}

export type StatementKind = "income" | "balance" | "cashflow";
export type Statements = Record<StatementKind, StatementRow[]>;

export interface StatementsResult {
  currency: string | null;
  sources: string[];
  annual: Statements;
  quarterly: Statements;
}

export const YEARS_SHOWN = 5;

// Yahoo's line items in the order they appear on the statement.
export const LINE_ITEMS: Record<StatementKind, string[]> = {
  income: [
    "TotalRevenue",
    "CostOfRevenue",
    "GrossProfit",
    "ResearchAndDevelopment",
    "SellingGeneralAndAdministration",
    "OperatingExpense",
    "OperatingIncome",
    "EBITDA",
    "InterestExpense",
    "PretaxIncome",
    "TaxProvision",
    "NetIncome",
    "BasicEPS",
    "DilutedEPS",
    "DilutedAverageShares",
  ],
  balance: [
    "CashAndCashEquivalents",
    "AccountsReceivable",
    "Inventory",
    "CurrentAssets",
    "NetPPE",
    "Goodwill",
    "TotalAssets",
    "AccountsPayable",
    "CurrentDebt",
    "CurrentLiabilities",
    "LongTermDebt",
    "TotalDebt",
    "TotalLiabilitiesNetMinorityInterest",
    "RetainedEarnings",
    "StockholdersEquity",
  ],
  cashflow: [
    "OperatingCashFlow",
    "DepreciationAndAmortization",
    "StockBasedCompensation",
    "CapitalExpenditure",
    "FreeCashFlow",
    "InvestingCashFlow",
    "CashDividendsPaid",
    "RepurchaseOfCapitalStock",
    "FinancingCashFlow",
  ],
};

const DAY = 86400000;
const PERIOD_MATCH_DAYS = 45;

/** Oldest first, without periods that report under a fifth of the usual lines. */
export function dropStubs(rows: StatementRow[]): StatementRow[] {
  const size = (r: StatementRow) =>
    Object.values(r.values).filter((v) => v != null).length;
  const fullest = Math.max(0, ...rows.map(size));
  return rows
    .filter((r) => size(r) >= Math.max(1, fullest * 0.2))
    .sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Adds the years and line items the primary source lacks. Periods are matched
 * by date, not calendar year: 52/53-week filers can close two fiscal years in
 * one. A figure the primary source reports is never overwritten.
 */
export function mergeRows(
  primary: StatementRow[],
  filings: StatementRow[]
): StatementRow[] {
  const merged = primary.map((r) => ({ date: r.date, values: { ...r.values } }));
  for (const filed of filings) {
    const match = merged.find(
      (r) =>
        Math.abs(Date.parse(r.date) - Date.parse(filed.date)) <=
        PERIOD_MATCH_DAYS * DAY
    );
    if (match) match.values = { ...filed.values, ...match.values };
    else merged.push({ date: filed.date, values: { ...filed.values } });
  }
  return merged.sort((a, b) => a.date.localeCompare(b.date));
}

export function fiscalYear(date: string): number {
  // A December year can close in the first days of January.
  return new Date(Date.parse(date) - 7 * DAY).getUTCFullYear();
}
