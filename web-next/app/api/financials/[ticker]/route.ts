import { NextResponse } from "next/server";
import { fetchStatements } from "@/lib/statements";

export async function GET(
  _request: Request,
  { params }: { params: Promise<{ ticker: string }> }
) {
  const { ticker } = await params;
  const symbol = decodeURIComponent(ticker).toUpperCase();

  const statements = await fetchStatements(symbol);
  if (!statements) {
    return NextResponse.json({ error: "not_found", symbol }, { status: 404 });
  }

  // A complete answer can be shared for an hour; a partial one is asked again.
  const complete =
    statements.annual.income.length > 0 && statements.quarterly.income.length > 0;
  return NextResponse.json(
    { symbol, ...statements },
    complete
      ? { headers: { "Cache-Control": "public, s-maxage=3600, stale-while-revalidate=86400" } }
      : undefined
  );
}
