import { NextRequest, NextResponse } from "next/server";
import { fetchChart, type Candle } from "@/lib/yahoo";
import { fetchStooqHistory } from "@/lib/stooq";

const RANGE_DAYS: Record<string, number> = {
  "5d": 7,
  "1mo": 31,
  "3mo": 93,
  "6mo": 186,
  "1y": 366,
  "2y": 731,
  "5y": 1827,
};

/** Stooq always sends the full history; keep the part that was asked for. */
function withinRange(candles: Candle[] | null, range: string): Candle[] | null {
  const days = RANGE_DAYS[range];
  if (!candles || !days) return candles;
  const from = Date.now() / 1000 - days * 86400;
  return candles.filter((c) => c.time >= from);
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await params;
  const symbol = decodeURIComponent(ticker).toUpperCase();
  const range = request.nextUrl.searchParams.get("range") ?? "1y";

  const chart = await fetchChart(symbol, range);
  if (chart && chart.candles.length > 0) {
    return NextResponse.json({
      symbol,
      source: "yahoo",
      currency: chart.currency,
      candles: chart.candles,
    });
  }

  const stooqCandles = withinRange(await fetchStooqHistory(symbol), range);
  if (stooqCandles && stooqCandles.length > 0) {
    return NextResponse.json({
      symbol,
      source: "stooq",
      currency: null,
      candles: stooqCandles,
    });
  }

  return NextResponse.json({ error: "not_found", symbol }, { status: 404 });
}
