export const NA = "—";

export const CURRENCY_SYMBOLS: Record<string, string> = {
  USD: "$",
  EUR: "€",
  GBP: "£",
  JPY: "¥",
  CNY: "¥",
  VND: "₫",
  HKD: "HK$",
  KRW: "₩",
  INR: "₹",
  SGD: "S$",
  AUD: "A$",
  CAD: "C$",
  CHF: "CHF ",
  TWD: "NT$",
};

export function currencySymbol(code?: string | null): string {
  if (!code) return "$";
  return CURRENCY_SYMBOLS[code.toUpperCase()] ?? code.toUpperCase() + " ";
}

function isFiniteNum(v: unknown): v is number {
  return typeof v === "number" && Number.isFinite(v);
}

export function num(v: number | null | undefined, decimals = 2): string {
  if (!isFiniteNum(v)) return NA;
  return v.toLocaleString("en-US", {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function money(
  v: number | null | undefined,
  currency = "USD",
  compact = true
): string {
  if (!isFiniteNum(v)) return NA;
  const sign = v < 0 ? "-" : "";
  const sym = sign + currencySymbol(currency);
  const abs = Math.abs(v);
  if (compact) {
    for (const [cut, suffix] of [[1e12, "T"], [1e9, "B"], [1e6, "M"], [1e3, "K"]] as const) {
      if (abs >= cut) return `${sym}${(abs / cut).toFixed(2)}${suffix}`;
    }
  }
  return `${sym}${num(abs, 2)}`;
}

export function price(v: number | null | undefined, currency = "USD"): string {
  if (!isFiniteNum(v)) return NA;
  return `${v < 0 ? "-" : ""}${currencySymbol(currency)}${num(Math.abs(v), 2)}`;
}

export function pct(v: number | null | undefined, decimals = 2): string {
  if (!isFiniteNum(v)) return NA;
  return `${(v * 100).toFixed(decimals)}%`;
}

export function asPct(v: number | null | undefined, decimals = 2): string {
  if (!isFiniteNum(v)) return NA;
  return `${v.toFixed(decimals)}%`;
}

export function ratio(v: number | null | undefined, decimals = 2): string {
  if (!isFiniteNum(v)) return NA;
  return `${v.toFixed(decimals)}x`;
}

export function safeDiv(
  numerator: number | null | undefined,
  denominator: number | null | undefined
): number | null {
  if (!isFiniteNum(numerator) || !isFiniteNum(denominator) || denominator === 0) {
    return null;
  }
  return numerator / denominator;
}

export function cagr(
  begin: number | null | undefined,
  end: number | null | undefined,
  years: number
): number | null {
  if (!isFiniteNum(begin) || !isFiniteNum(end) || begin <= 0 || years <= 0) {
    return null;
  }
  return Math.pow(end / begin, 1 / years) - 1;
}

export function dateStr(d: string | number | Date | null | undefined): string {
  if (!d) return NA;
  const date = new Date(d);
  if (Number.isNaN(date.getTime())) return NA;
  return date.toISOString().slice(0, 10);
}
