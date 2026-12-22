import { yahooFetch } from "./yahoo";
import { dropStubs, type StatementKind, type StatementRow, type Statements } from "./statement-model";

// XBRL tags per line item, in order of preference. Every tag contributes the
// years the ones before it lack, because companies change tags over time.
const TAGS: Record<StatementKind, Record<string, string[]>> = {
  income: {
    TotalRevenue: [
      "RevenueFromContractWithCustomerExcludingAssessedTax",
      "Revenues",
      "SalesRevenueNet",
      "RevenueFromContractWithCustomerIncludingAssessedTax",
      "RevenuesNetOfInterestExpense",
      "Revenue",
    ],
    CostOfRevenue: ["CostOfRevenue", "CostOfGoodsAndServicesSold", "CostOfGoodsSold", "CostOfSales"],
    GrossProfit: ["GrossProfit"],
    ResearchAndDevelopment: ["ResearchAndDevelopmentExpense"],
    SellingGeneralAndAdministration: ["SellingGeneralAndAdministrativeExpense"],
    OperatingExpense: ["OperatingExpenses"],
    OperatingIncome: ["OperatingIncomeLoss", "ProfitLossFromOperatingActivities"],
    InterestExpense: ["InterestExpense", "InterestExpenseNonoperating"],
    PretaxIncome: [
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesExtraordinaryItemsNoncontrollingInterest",
      "IncomeLossFromContinuingOperationsBeforeIncomeTaxesMinorityInterestAndIncomeLossFromEquityMethodInvestments",
      "ProfitLossBeforeTax",
    ],
    TaxProvision: ["IncomeTaxExpenseBenefit", "IncomeTaxExpenseContinuingOperations"],
    NetIncome: ["NetIncomeLoss", "ProfitLossAttributableToOwnersOfParent", "ProfitLoss"],
    BasicEPS: ["EarningsPerShareBasic", "BasicEarningsLossPerShare"],
    DilutedEPS: ["EarningsPerShareDiluted", "DilutedEarningsLossPerShare"],
    DilutedAverageShares: ["WeightedAverageNumberOfDilutedSharesOutstanding"],
  },
  balance: {
    CashAndCashEquivalents: ["CashAndCashEquivalentsAtCarryingValue"],
    AccountsReceivable: ["AccountsReceivableNetCurrent"],
    Inventory: ["InventoryNet"],
    CurrentAssets: ["AssetsCurrent"],
    NetPPE: ["PropertyPlantAndEquipmentNet"],
    Goodwill: ["Goodwill"],
    TotalAssets: ["Assets"],
    AccountsPayable: ["AccountsPayableCurrent"],
    CurrentLiabilities: ["LiabilitiesCurrent"],
    LongTermDebt: ["LongTermDebtNoncurrent"],
    TotalLiabilitiesNetMinorityInterest: ["Liabilities"],
    RetainedEarnings: ["RetainedEarningsAccumulatedDeficit", "RetainedEarnings"],
    StockholdersEquity: ["StockholdersEquity", "EquityAttributableToOwnersOfParent"],
  },
  cashflow: {
    OperatingCashFlow: [
      "NetCashProvidedByUsedInOperatingActivities",
      "NetCashProvidedByUsedInOperatingActivitiesContinuingOperations",
      "CashFlowsFromUsedInOperatingActivities",
    ],
    DepreciationAndAmortization: ["DepreciationDepletionAndAmortization", "DepreciationAmortizationAndAccretionNet"],
    StockBasedCompensation: ["ShareBasedCompensation"],
    CapitalExpenditure: ["PaymentsToAcquirePropertyPlantAndEquipment"],
    InvestingCashFlow: ["NetCashProvidedByUsedInInvestingActivities"],
    CashDividendsPaid: ["PaymentsOfDividendsCommonStock", "PaymentsOfDividends"],
    RepurchaseOfCapitalStock: ["PaymentsForRepurchaseOfCommonStock"],
    FinancingCashFlow: ["NetCashProvidedByUsedInFinancingActivities"],
  },
};
// Filed as positive payments; shown as negative cash flows.
const OUTFLOWS = ["CapitalExpenditure", "CashDividendsPaid", "RepurchaseOfCapitalStock"];
const ANNUAL_FORMS = /^(10-K|20-F|40-F)(\/A)?$/;
const DAY = 86400000;

interface Fact {
  start?: string;
  end: string;
  val: number;
  form?: string;
  filed?: string;
}
type Facts = Record<string, Record<string, { units?: Record<string, Fact[]> }>>;
export interface Split {
  date: string;
  ratio: number;
}

// The SEC asks automated clients for a contact address. Set SEC_CONTACT to an
// email address you monitor.
async function secJson<T>(url: string): Promise<T | null> {
  try {
    const contact = process.env.SEC_CONTACT ?? "";
    const res = await fetch(url, {
      headers: { "User-Agent": `Investment Terminal research app ${contact}`.trim() },
      signal: AbortSignal.timeout(15000),
    });
    return res.ok ? ((await res.json()) as T) : null;
  } catch {
    return null;
  }
}

let cikByTicker: Map<string, string> | null = null;

async function findCik(symbol: string): Promise<string | null> {
  if (symbol.includes(".")) return null; // listed outside the US
  return (await cikFromYahoo(symbol)) ?? (await cikFromDirectory(symbol));
}

/** Yahoo's filing links end in the issuer's key. */
async function cikFromYahoo(symbol: string): Promise<string | null> {
  const url = `https://query2.finance.yahoo.com/v10/finance/quoteSummary/${encodeURIComponent(symbol)}?modules=secFilings`;
  const res = (await yahooFetch(url, true)) ?? (await yahooFetch(url));
  if (!res) return null;
  try {
    const filings: { edgarUrl?: string }[] =
      (await res.json())?.quoteSummary?.result?.[0]?.secFilings?.filings ?? [];
    const counts = new Map<string, number>();
    for (const f of filings) {
      const key = f.edgarUrl?.match(/_(\d{1,10})$/)?.[1];
      if (key) counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    const top = [...counts].sort((a, b) => b[1] - a[1])[0];
    return top ? top[0].padStart(10, "0") : null;
  } catch {
    return null;
  }
}

/** The SEC's directory answers only clients that declare a contact. */
async function cikFromDirectory(symbol: string): Promise<string | null> {
  if (!process.env.SEC_CONTACT) return null;
  if (!cikByTicker) {
    const rows = await secJson<Record<string, { cik_str: number; ticker: string }>>(
      "https://www.sec.gov/files/company_tickers.json"
    );
    if (!rows) return null;
    cikByTicker = new Map(
      Object.values(rows).map((r) => [r.ticker.toUpperCase(), String(r.cik_str).padStart(10, "0")])
    );
  }
  return cikByTicker.get(symbol.toUpperCase()) ?? null;
}

async function fetchSplits(symbol: string): Promise<Split[]> {
  const res = await yahooFetch(
    `https://query2.finance.yahoo.com/v8/finance/chart/${encodeURIComponent(symbol)}?range=10y&interval=3mo&events=split`
  );
  if (!res) return [];
  try {
    const events = (await res.json())?.chart?.result?.[0]?.events?.splits ?? {};
    return Object.values(events as Record<string, { date: number; numerator: number; denominator: number }>)
      .filter((s) => s.numerator > 0 && s.denominator > 0)
      .map((s) => ({
        date: new Date(s.date * 1000).toISOString().slice(0, 10),
        ratio: s.numerator / s.denominator,
      }));
  } catch {
    return [];
  }
}

export function parseSecFacts(facts: Facts, currency: string, splits: Split[]): Statements {
  const pool = { ...facts["us-gaap"], ...facts["ifrs-full"] };
  const parse = (kind: StatementKind): StatementRow[] => {
    const rows = new Map<string, StatementRow>();
    for (const [item, tags] of Object.entries(TAGS[kind])) {
      for (const tag of tags) {
        const values = new Map<string, number>();
        for (const unit of [currency, `${currency}/shares`, "shares"]) {
          // Oldest filing first, so a later restatement replaces the original.
          const entries = [...(pool[tag]?.units?.[unit] ?? [])].sort((a, b) =>
            (a.filed ?? "").localeCompare(b.filed ?? "")
          );
          for (const e of entries) {
            if (!ANNUAL_FORMS.test(e.form ?? "")) continue;
            if (kind !== "balance") {
              // One tag carries quarters and years; only the length tells them apart.
              const days = (Date.parse(e.end) - Date.parse(e.start ?? "")) / DAY;
              if (!(days >= 330 && days <= 400)) continue;
            }
            // Filings use the share basis of their day; Yahoo restates history.
            const factor =
              unit === currency
                ? 1
                : splits.filter((s) => s.date > (e.filed ?? "9999")).reduce((f, s) => f * s.ratio, 1);
            values.set(e.end, unit === "shares" ? e.val * factor : e.val / factor);
          }
        }
        for (const [end, value] of values) {
          const row = rows.get(end) ?? { date: end, values: {} };
          row.values[item] ??= OUTFLOWS.includes(item) ? -Math.abs(value) : value;
          rows.set(end, row);
        }
      }
    }
    for (const { values: v } of rows.values()) {
      if (v.TotalRevenue != null && v.CostOfRevenue != null) v.GrossProfit ??= v.TotalRevenue - v.CostOfRevenue;
      if (v.OperatingCashFlow != null && v.CapitalExpenditure != null)
        v.FreeCashFlow ??= v.OperatingCashFlow + v.CapitalExpenditure;
    }
    return dropStubs([...rows.values()]);
  };
  return { income: parse("income"), balance: parse("balance"), cashflow: parse("cashflow") };
}

/** Annual statements rebuilt from the company's own filings, US-listed only. */
export async function fetchSecAnnual(symbol: string, currency: string): Promise<Statements | null> {
  const cik = await findCik(symbol);
  if (!cik) return null;
  const [data, splits] = await Promise.all([
    secJson<{ facts?: Facts }>(`https://data.sec.gov/api/xbrl/companyfacts/CIK${cik}.json`),
    fetchSplits(symbol),
  ]);
  return data?.facts ? parseSecFacts(data.facts, currency, splits) : null;
}
