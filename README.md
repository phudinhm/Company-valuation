# Investment Terminal

A Streamlit workbench for fundamental equity research: pull a company's reported
financials, value it, compare it with live-matched peers, and export the result as
a self-contained report.

```bash
pip install -r requirements.txt
streamlit run app.py
```

## Deployment

The app runs on [Streamlit Community Cloud](https://share.streamlit.io), which
follows `main` and rebuilds on every push. Point it at this repository and pick
`app.py` as the entry point; no other configuration is needed.

It cannot be hosted on a serverless platform. Streamlit is a long-running server
that holds a websocket open to each browser session, so a runtime that invokes a
function per request — Vercel's Python runtime among them — has nothing to call.
Any host that runs a persistent process works: Render, Railway, Fly.io, Cloud
Run, or a container anywhere, started with:

```bash
streamlit run app.py --server.port $PORT --server.address 0.0.0.0
```

## Modules

| # | Module | Answers |
|---|--------|---------|
| 00 | Guide & Method | How each module works, and the assumptions behind every calculated figure. |
| 01 | Executive Dashboard | Composite screen, headline metrics, margins and returns, dividends, analyst consensus and price targets, quality flags. |
| 02 | Key Statistics | The full statistics sheet: profitability, management effectiveness, income statement, balance sheet, cash flow, trading history, share statistics, dividends and splits. |
| 03 | Estimates & Revisions | Revenue and earnings estimates, the beat-and-miss record against them, quarterly revenue versus earnings with the margin line, EPS trend and revision counts. |
| 04 | Technical Analysis | Trend, momentum, volatility — and a forward projection from three independent methods. |
| 05 | Financial Statements | Reported line items on an Annual, Quarterly or TTM basis, common-size figures beside live industry medians, a line-by-line explanation of every item, and the market's primary filing source. |
| 06 | Cash Flow Quality | Whether reported profit turns into cash, and what it costs to keep the business running. |
| 07 | Capital Allocation | ROIC against WACC, incremental return on new capital, and where the cash actually went. |
| 08 | Solvency & Debt | Maturity profile, leverage, interest cover, and a refinancing stress test at higher rates. |
| 09 | Dilution & Owner Earnings | Share-count creep, stock compensation, and free cash flow per share after it. |
| 10 | Intrinsic Valuation | Three-phase DCF, reverse DCF, scenarios, sensitivity grid, cross-method summary. |
| 11 | Peer Comparables | Percentile ranking, growth-versus-valuation regression, peer-implied price ranges. |
| 12 | Compare Companies | Two or more companies side by side: rebased performance, comparison matrix, profile scores, return correlation. |
| 13 | Risk & Scenarios | Volatility, drawdown, value at risk, expected shortfall, Monte Carlo simulation. |
| 14 | Investment Simulator | What a lump sum, or a monthly contribution, invested on a past date would be worth now. |
| 15 | Portfolio | Allocation against policy targets, drift, concentration guardrails, time-weighted and money-weighted return. |
| 16 | Price & Capital Dynamics | Price against market cap, an automatic wall of worry, news from three feeds plus generated search terms, and the EV bridge. |
| 17 | Market Leaders | Cross-company ranking by size and revenue, global or within one market, with three-year trajectories. |

## Coverage

Any listed company on any market yfinance can reach. Nothing about the company
universe is bundled with the app:

* **Search** resolves a name or partial symbol through four independent routes —
  `yf.Search`, `yf.Lookup`, Yahoo's raw search endpoint, and, when all of those
  are throttled, by probing the query as a symbol across every market suffix in
  parallel. One rate-limited endpoint cannot make a real company look
  nonexistent.
* **Markets** are selectable for every Yahoo exchange suffix, from Vietnam and
  Vietnam's HOSE through to Brazil, Saudi Arabia and the Nordics.
* **Quotes degrade gracefully.** When Yahoo's quote endpoint is rate-limited —
  routine on shared cloud hosting — the headline metrics are recomputed from the
  company's own filings, and the page says which figures were computed rather
  than quoted.
* **News comes from three routes** — the provider's per-ticker feed, its search
  endpoint, and Google News RSS queried by company *name* rather than symbol,
  which is what finds coverage for listings the financial feeds ignore. When
  every feed is empty the app generates search terms from the company's own
  name, sector and industry, each linked to a live search.
* **Analyst data comes from the coverage endpoints**, not from the quote
  response — consensus, price target range, estimates, the beat-and-miss record,
  EPS trend and revision counts are all published separately from `info`.
* **Two independent backup providers**, neither needing an API key, so they work
  on any deployment without configuration:
  * **Stooq** — daily price history for most developed markets, used whenever
    Yahoo's price endpoint returns nothing.
  * **SEC EDGAR XBRL company facts** — the filings themselves, from the
    regulator. Yahoo carries four fiscal years, so for US filers the **fifth
    year** and any line item Yahoo left blank come from here, as do all three
    statements when Yahoo returns none. Outside the US the app shows the four
    years Yahoo has and says so. The SEC may refuse requests that carry no
    contact address: set `SEC_CONTACT` (environment variable or Streamlit
    secret) to an email address you monitor.

  * **Exchange rates** come from Yahoo, then the open ExchangeRate-API endpoint
    (which carries currencies the ECB feed does not, the Vietnamese dong among
    them), then Frankfurter's ECB reference rates. The rate actually applied and
    the provider that supplied it are stated in the page header.

  Whichever source answered is named in the provenance panel at the foot of
  every view. With Yahoo entirely unavailable, the executive dashboard still
  renders 20 of its 29 metric tiles from these two.
* **Primary sources are linked per market**, with that market's own reporting
  rhythm: SEC EDGAR for the US, HOSE and Vietstock for Vietnam, EDINET for
  Japan, HKEXnews for Hong Kong, and so on.

## How it is built

* **`app.py`** is the whole application, organised in nine numbered sections:
  design system, formatting, data layer, analytics, UI components, reporting,
  navigation, modules, export.
* **All network access is confined to the data layer** and cached. Quotes and
  news refresh every 15 minutes, statements and FX every hour. Moving a slider
  or switching theme never refetches anything.
* **Fan-out fetches run in parallel.** Peer tables, leaderboards and sector
  filters use a thread pool rather than a serial loop.
* **Every chart is rendered through one `figure()` helper**, which requires a
  numbered caption plus a "what it shows / how to read it / why it matters"
  explanation, and offers the underlying data as CSV.
* **Any view exports** to a standalone HTML report with its charts still
  interactive; statements export as CSV.
* **One currency per company.** Pence quotes become pounds, and accounts filed
  in another currency (an ADR, for example) are translated into the trading
  currency at today's rate before any ratio is computed. If no rate is
  available the app says so and never assumes 1:1.
* **Tests run offline** against a small simulated market:
  `pip install -r requirements-dev.txt`, then `pytest -n auto tests`.
* **Nothing is stored.** The portfolio table lives in the browser session only —
  it is never written to disk or sent anywhere.

## Data and limitations

Everything comes from Yahoo Finance via `yfinance`. Coverage is uneven outside
the United States, statements are occasionally restated or misclassified, and
some fields are missing entirely for smaller listings. The app degrades to an
explicit "not available" rather than substituting zero, and states the FX rate
applied to every converted figure. Verify against primary filings before
anything consequential rests on a number here.

Educational research tool — not investment advice.

*Legacy modules `config.py`, `finance_engine.py`, `valuation.py`, `utils.py` and
`data_loader.py` predate the current single-file application and are not imported
by it.*
