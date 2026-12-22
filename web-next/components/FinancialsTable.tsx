"use client";

import { useState } from "react";
import {
  LINE_ITEMS,
  YEARS_SHOWN,
  fiscalYear,
  type StatementKind,
  type StatementRow,
} from "@/lib/statement-model";
import { NA, currencySymbol, num } from "@/lib/format";

const LABELS: Record<string, string> = {
  TotalRevenue: "Total revenue",
  CostOfRevenue: "Cost of revenue",
  GrossProfit: "Gross profit",
  ResearchAndDevelopment: "R&D",
  SellingGeneralAndAdministration: "SG&A",
  OperatingExpense: "Operating expenses",
  OperatingIncome: "Operating income",
  InterestExpense: "Interest expense",
  PretaxIncome: "Pretax income",
  TaxProvision: "Income tax",
  NetIncome: "Net income",
  BasicEPS: "EPS, basic",
  DilutedEPS: "EPS, diluted",
  DilutedAverageShares: "Diluted shares",
  CashAndCashEquivalents: "Cash and equivalents",
  AccountsReceivable: "Accounts receivable",
  CurrentAssets: "Current assets",
  NetPPE: "Net PP&E",
  TotalAssets: "Total assets",
  AccountsPayable: "Accounts payable",
  CurrentDebt: "Current debt",
  CurrentLiabilities: "Current liabilities",
  LongTermDebt: "Long-term debt",
  TotalDebt: "Total debt",
  TotalLiabilitiesNetMinorityInterest: "Total liabilities",
  RetainedEarnings: "Retained earnings",
  StockholdersEquity: "Shareholders' equity",
  OperatingCashFlow: "Operating cash flow",
  DepreciationAndAmortization: "Depreciation & amortization",
  StockBasedCompensation: "Stock-based compensation",
  CapitalExpenditure: "Capital expenditure",
  FreeCashFlow: "Free cash flow",
  InvestingCashFlow: "Investing cash flow",
  CashDividendsPaid: "Dividends paid",
  RepurchaseOfCapitalStock: "Share buybacks",
  FinancingCashFlow: "Financing cash flow",
};
const SUBTOTALS = new Set([
  "TotalRevenue",
  "GrossProfit",
  "OperatingIncome",
  "NetIncome",
  "TotalAssets",
  "StockholdersEquity",
  "OperatingCashFlow",
  "FreeCashFlow",
]);
const MARGINS: Record<string, string> = {
  GrossProfit: "Gross margin",
  OperatingIncome: "Operating margin",
  NetIncome: "Net margin",
};
const PER_SHARE = new Set(["BasicEPS", "DilutedEPS"]);

const label = (key: string) => LABELS[key] ?? key;
const share = (v: number | null | undefined, base: number | null | undefined) =>
  v != null && base ? `${((v / base) * 100).toFixed(1)}%` : NA;

function periodLabel(date: string, basis: "annual" | "quarterly") {
  return basis === "annual"
    ? `FY${fiscalYear(date)}`
    : new Date(date).toLocaleDateString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
}

export function FinancialsTable({
  kind,
  rows,
  basis,
  currency,
  baseKey,
}: {
  kind: StatementKind;
  rows: StatementRow[];
  basis: "annual" | "quarterly";
  currency: string | null;
  baseKey?: string;
}) {
  const [commonSize, setCommonSize] = useState(false);

  if (rows.length === 0) {
    return (
      <div className="card kpi-sub">
        No {basis} figures came back for this statement. Try the other period
        above, or reload in a few minutes.
      </div>
    );
  }

  const periods = [...rows].sort((a, b) => b.date.localeCompare(a.date));
  const keys = LINE_ITEMS[kind].filter((k) => periods.some((r) => r.values[k] != null));
  const relative = commonSize && baseKey != null;
  const cell = (key: string, r: StatementRow) => {
    const v = r.values[key];
    if (relative) return share(v, r.values[baseKey]);
    if (v == null) return NA;
    return PER_SHARE.has(key) ? num(v, 2) : num(v / 1e6, 0);
  };
  const shown = relative
    ? keys.filter((k) => !PER_SHARE.has(k) && k !== "DilutedAverageShares")
    : keys;

  return (
    <div className="card">
      <div className="flex flex-wrap items-center justify-between gap-2 mb-3 kpi-sub">
        <span>
          {relative
            ? `Share of ${label(baseKey).toLowerCase()}`
            : `${currency ?? "Reported currency"} millions${kind === "income" ? ", except per share" : ""}`}
        </span>
        {baseKey && (
          <label className="flex items-center gap-2 cursor-pointer">
            <input
              type="checkbox"
              checked={commonSize}
              onChange={(e) => setCommonSize(e.target.checked)}
            />
            Common size (% of {label(baseKey).toLowerCase()})
          </label>
        )}
      </div>
      <div className="overflow-x-auto">
        <table className="w-full text-sm mono whitespace-nowrap">
          <thead>
            <tr className="border-b" style={{ borderColor: "var(--border)" }}>
              <th scope="col" className="py-2 pr-4 kpi-label font-normal text-left">Line item</th>
              {periods.map((r) => (
                <th
                  key={r.date}
                  scope="col"
                  title={`Period ended ${r.date}`}
                  className="py-2 pl-4 kpi-label font-normal text-right"
                >
                  {periodLabel(r.date, basis)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.flatMap((key) => {
              const line = (
                <tr
                  key={key}
                  className="border-b"
                  style={{ borderColor: "var(--border)", fontWeight: SUBTOTALS.has(key) ? 600 : 400 }}
                >
                  <th scope="row" className="py-1.5 pr-4 text-left" style={{ fontWeight: "inherit" }}>
                    {label(key)}
                    {!relative && PER_SHARE.has(key) && currency ? ` (${currencySymbol(currency).trim()})` : ""}
                  </th>
                  {periods.map((r) => (
                    <td key={r.date} className="py-1.5 pl-4 text-right">{cell(key, r)}</td>
                  ))}
                </tr>
              );
              if (relative || kind !== "income" || !MARGINS[key]) return [line];
              return [
                line,
                <tr key={`${key}-margin`} className="border-b kpi-sub" style={{ borderColor: "var(--border)" }}>
                  <th scope="row" className="py-1.5 pr-4 pl-3 text-left font-normal">{MARGINS[key]}</th>
                  {periods.map((r) => (
                    <td key={r.date} className="py-1.5 pl-4 text-right">
                      {share(r.values[key], r.values.TotalRevenue)}
                    </td>
                  ))}
                </tr>,
              ];
            })}
          </tbody>
        </table>
      </div>
      {basis === "annual" && periods.length < YEARS_SHOWN && (
        <p className="kpi-sub mt-3">
          {periods.length} of {YEARS_SHOWN} years are available. Yahoo carries four fiscal years; earlier ones
          come from SEC filings, which cover US-listed companies only.
        </p>
      )}
    </div>
  );
}
