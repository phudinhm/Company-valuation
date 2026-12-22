import type { QuoteSummary } from "./yahoo";

// Exchanges that quote shares in a hundredth of the currency.
const MINOR_UNITS: Record<string, string> = { GBp: "GBP", GBX: "GBP", ZAc: "ZAR", ILA: "ILS" };

export function majorUnit(currency: string | null): { currency: string | null; scale: number } {
  const major = currency ? MINOR_UNITS[currency] : undefined;
  return major ? { currency: major, scale: 0.01 } : { currency, scale: 1 };
}

const PRICE_FIELDS = [
  "regularMarketPrice",
  "previousClose",
  "fiftyTwoWeekHigh",
  "fiftyTwoWeekLow",
  "fiftyDayAverage",
  "twoHundredDayAverage",
  "targetMeanPrice",
  "targetHighPrice",
  "targetLowPrice",
] as const;
const REPORTED_FIELDS = [
  "totalRevenue",
  "grossProfits",
  "ebitda",
  "netIncomeToCommon",
  "totalCash",
  "totalDebt",
  "operatingCashflow",
  "freeCashflow",
] as const;

const divide = (a: number | null, b: number | null) => (a != null && b != null && b > 0 ? a / b : null);

/**
 * Restates a quote in the major unit of its trading currency, so price, market
 * value and accounts can be divided by one another. `rate` converts the
 * reporting currency into it; null means none was available, and then every
 * figure that would need it is blank rather than wrong.
 */
export function alignUnits(summary: QuoteSummary, rate: number | null): QuoteSummary {
  const { currency, scale } = majorUnit(summary.currency);
  const reported = majorUnit(summary.financialCurrency).currency ?? currency;
  const out: QuoteSummary = { ...summary, currency, financialCurrency: reported };
  if (scale !== 1) {
    for (const k of PRICE_FIELDS) out[k] = out[k] == null ? null : out[k]! * scale;
    // Pence over pounds: out by a factor of a hundred.
    for (const [k, eps] of [["trailingPE", out.trailingEps], ["forwardPE", out.forwardEps]] as const) {
      const pe = divide(out.regularMarketPrice, eps);
      if (pe != null && out[k] != null && out[k]! / pe > 50) out[k] = pe;
    }
    out.priceToBook = divide(out.regularMarketPrice, out.bookValue);
  }
  if (reported === currency) return out;

  for (const k of REPORTED_FIELDS) out[k] = out[k] == null || rate == null ? null : out[k]! * rate;
  const ev =
    out.marketCap != null && rate != null
      ? out.marketCap + (out.totalDebt ?? 0) - (out.totalCash ?? 0)
      : null;
  out.enterpriseToEbitda = divide(ev, out.ebitda);
  out.enterpriseToRevenue = divide(ev, out.totalRevenue);
  // Book value is per ordinary share; a depositary receipt may hold several.
  out.priceToBook = null;
  out.bookValue = null;
  return out;
}
