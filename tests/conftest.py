"""Offline stand-ins for every network route the app uses.

`tests/` never touches the internet: yfinance and urllib are replaced with a
small, internally consistent market so the arithmetic can be checked exactly.
"""
import io
import json
import os
import pathlib
import sys
import urllib.error

import numpy as np
import pandas as pd
import pytest

# Magic rewrites the whole script's syntax tree on every run: ~3s a page.
os.environ.setdefault("STREAMLIT_RUNNER_MAGIC_ENABLED", "false")

ROOT = pathlib.Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT))
APP = str(ROOT / "app.py")

# AAPL as filed, USD. FY2022 is only reachable through the SEC in this fixture,
# because Yahoo carries four fiscal years.
AAPL_REV = {2022: 394.328e9, 2023: 383.285e9, 2024: 391.035e9, 2025: 416.161e9, 2026: 478.834e9}
AAPL_NI = {2022: 99.803e9, 2023: 96.995e9, 2024: 93.736e9, 2025: 112.010e9, 2026: 132.175e9}

PROFILE = {
    # price currency, statement currency, price, shares, revenue scale, last FY end
    "AAPL": dict(cur="USD", fin="USD", price=270.0, shares=14.7e9, fye="09-30", years=(2023, 2024, 2025, 2026)),
    # ADR: priced in USD, files in TWD
    "TSM": dict(cur="USD", fin="TWD", price=300.0, shares=5.186e9, fye="12-31", years=(2022, 2023, 2024, 2025)),
    # London: priced in pence, files in pounds
    "ULVR.L": dict(cur="GBp", fin="GBP", price=4500.0, shares=2.5e9, fye="12-31", years=(2022, 2023, 2024, 2025)),
    "SAP.DE": dict(cur="EUR", fin="EUR", price=240.0, shares=1.17e9, fye="12-31", years=(2022, 2023, 2024, 2025)),
    "MSFT": dict(cur="USD", fin="USD", price=480.0, shares=7.43e9, fye="06-30", years=(2023, 2024, 2025, 2026)),
}
REVENUE = {"TSM": 3.0e12, "ULVR.L": 60e9, "SAP.DE": 36e9, "MSFT": 280e9}
FX_USD = {"USD": 1.0, "EUR": 1.10, "GBP": 1.25, "TWD": 1 / 32.0, "VND": 1 / 25000.0, "JPY": 1 / 150.0}


def annual_series(ticker):
    p = PROFILE.get(ticker)
    if not p:
        return {}, {}
    if ticker == "AAPL":
        return ({y: AAPL_REV[y] for y in p["years"]}, {y: AAPL_NI[y] for y in p["years"]})
    rev = {y: REVENUE[ticker] * (0.9 + 0.05 * i) for i, y in enumerate(p["years"])}
    return rev, {y: v * 0.25 for y, v in rev.items()}


def statements(ticker, quarterly=False):
    p = PROFILE[ticker]
    rev, ni = annual_series(ticker)
    if quarterly:
        last = max(rev)
        ends = pd.date_range(end=pd.Timestamp(f"{last}-{p['fye']}"), periods=5, freq="QE")
        cols = {e: (rev[last] / 4, ni[last] / 4) for e in ends}
        q = 4.0
    else:
        cols = {pd.Timestamp(f"{y}-{p['fye']}"): (rev[y], ni[y]) for y in rev}
        q = 1.0
    inc, bs, cf = {}, {}, {}
    for end, (r, n) in cols.items():
        full = r * q
        inc[end] = {
            "Total Revenue": r, "Cost Of Revenue": r * .53, "Gross Profit": r * .47,
            "Operating Expense": r * .15, "Research And Development": r * .08,
            "Selling General And Administration": r * .07, "Operating Income": r * .32,
            "EBIT": r * .32, "EBITDA": r * .35, "Interest Expense": r * .005,
            "Pretax Income": n / .8, "Tax Provision": n / .8 * .2, "Net Income": n,
            "Basic EPS": n / p["shares"], "Diluted EPS": n / p["shares"],
            "Basic Average Shares": p["shares"], "Diluted Average Shares": p["shares"],
            "Tax Rate For Calcs": .2}
        bs[end] = {
            "Cash And Cash Equivalents": full * .10, "Accounts Receivable": full * .08, "Inventory": full * .02,
            "Current Assets": full * .35, "Net PPE": full * .12, "Goodwill": full * .02,
            "Total Assets": full * .9, "Accounts Payable": full * .12, "Current Debt": full * .04,
            "Current Liabilities": full * .33, "Long Term Debt": full * .2, "Total Debt": full * .24,
            "Total Liabilities Net Minority Interest": full * .7, "Retained Earnings": full * .05,
            "Stockholders Equity": full * .2, "Share Issued": p["shares"], "Ordinary Shares Number": p["shares"]}
        cf[end] = {
            "Net Income": n, "Operating Cash Flow": n * 1.15, "Depreciation And Amortization": r * .03,
            "Stock Based Compensation": r * .03, "Capital Expenditure": -r * .03,
            "Free Cash Flow": n * 1.15 - r * .03, "Investing Cash Flow": -r * .03,
            "Financing Cash Flow": -n, "Cash Dividends Paid": -n * .15, "Repurchase Of Capital Stock": -n * .7,
            "End Cash Position": full * .1}
    out = []
    for d in (inc, bs, cf):
        f = pd.DataFrame(d)
        f = f[sorted(f.columns, reverse=True)]
        if not quarterly:  # Yahoo often heads an extra oldest year and leaves it blank
            f[min(f.columns) - pd.DateOffset(years=1)] = np.nan
        out.append(f)
    return out


def info(ticker):
    p = PROFILE.get(ticker)
    if not p:
        return {}
    rev, ni = annual_series(ticker)
    r, n = rev[max(rev)], ni[max(ni)]
    major = 100.0 if p["cur"] == "GBp" else 1.0
    fx = FX_USD[p["fin"]] / FX_USD["GBP" if p["cur"] == "GBp" else p["cur"]]
    mcap = p["price"] / major * p["shares"]           # Yahoo: pounds, not pence
    eps = n * fx / p["shares"]
    return {
        "longName": f"{ticker} Inc.", "shortName": ticker, "sector": "Technology", "industry": "Consumer Electronics",
        "currency": p["cur"], "financialCurrency": p["fin"], "currentPrice": p["price"],
        "previousClose": p["price"] * .99, "marketCap": mcap, "sharesOutstanding": p["shares"],
        "trailingEps": eps, "trailingPE": p["price"] / major / eps, "forwardPE": 20.0,
        "bookValue": r * .2 / p["shares"], "priceToBook": p["price"] / (r * .2 / p["shares"]),
        "totalRevenue": r, "ebitda": r * .35, "freeCashflow": n * 1.15 - r * .03, "operatingCashflow": n * 1.15,
        "totalDebt": r * .24, "totalCash": r * .1, "enterpriseValue": mcap + r * .14,
        "enterpriseToRevenue": (mcap + r * .14) / r, "enterpriseToEbitda": (mcap + r * .14) / (r * .35),
        "priceToSalesTrailing12Months": mcap / r,
        "returnOnEquity": n / (r * .2), "returnOnAssets": n / (r * .9), "operatingMargins": .32,
        "grossMargins": .47, "profitMargins": n / r, "currentRatio": 1.06, "debtToEquity": 120.0,
        "revenueGrowth": .08, "earningsGrowth": .1, "beta": 1.1,
        "fiftyTwoWeekHigh": p["price"] * 1.1, "fiftyTwoWeekLow": p["price"] * .7,
        "fiftyDayAverage": p["price"] * .97, "twoHundredDayAverage": p["price"] * .9,
        "targetMeanPrice": p["price"] * 1.1, "dividendRate": 1.0, "exchange": "TST", "fullTimeEmployees": 1000}


def history(ticker, days=1300):
    if ticker == "^TNX":
        idx = pd.bdate_range(end=pd.Timestamp.now().normalize(), periods=5)
        return pd.DataFrame({"Close": 4.2}, index=idx)
    if ticker.endswith("=X"):
        pair = ticker[:-2]
        if pair[:3] not in FX_USD or pair[3:] not in FX_USD:
            return pd.DataFrame()
        rate, days = FX_USD[pair[:3]] / FX_USD[pair[3:]], 5
        idx = pd.bdate_range(end=pd.Timestamp.now().normalize(), periods=days)
        return pd.DataFrame({"Close": rate}, index=idx)
    if ticker not in PROFILE and ticker not in ("SPY", "QQQ"):
        return pd.DataFrame()
    price = PROFILE.get(ticker, {"price": 600.0})["price"]
    idx = pd.bdate_range(end=pd.Timestamp.now().normalize(), periods=days, tz="America/New_York")
    walk = np.random.default_rng(len(ticker)).normal(0.0004, 0.014, days).cumsum()
    close = price * np.exp(walk - walk[-1])
    return pd.DataFrame({"Open": close * .995, "High": close * 1.01, "Low": close * .99, "Close": close,
                         "Volume": 1e7, "Dividends": 0.0, "Stock Splits": 0.0}, index=idx)


class FakeMarket:
    """Knobs a test can turn: which statements come back empty, and a call log."""

    def __init__(self):
        self.empty = set()      # {"income_stmt", ...}
        self.calls = []
        self.sec_up = True
        self.sec_links = {"AAPL": [
            {"edgarUrl": "https://finance.yahoo.com/sec-filing/AAPL/0000320193-26-000026_320193"}]}
        self.splits = {}
        self.fx_up = True
        self.quote_up = True
        self.series_up = True

    def ticker(self, symbol, session=None):
        market = self

        class T:
            def _stmt(self, attr, i, quarterly):
                market.calls.append((symbol, attr))
                if attr in market.empty or symbol not in PROFILE:
                    return pd.DataFrame()
                return statements(symbol, quarterly)[i]

            info = property(lambda s: info(symbol) if market.quote_up else {})
            income_stmt = property(lambda s: s._stmt("income_stmt", 0, False))
            balance_sheet = property(lambda s: s._stmt("balance_sheet", 1, False))
            cash_flow = property(lambda s: s._stmt("cash_flow", 2, False))
            quarterly_income_stmt = property(lambda s: s._stmt("quarterly_income_stmt", 0, True))
            quarterly_balance_sheet = property(lambda s: s._stmt("quarterly_balance_sheet", 1, True))
            quarterly_cash_flow = property(lambda s: s._stmt("quarterly_cash_flow", 2, True))
            splits = property(lambda s: market.splits.get(symbol, pd.Series(dtype="float64")))
            sec_filings = property(lambda s: market.sec_links.get(symbol, []))
            fast_info = {}
            news = []
            calendar = {}
            analyst_price_targets = {}

            def history(self, period="1y", interval="1d", **kw):
                if symbol.endswith("=X") and not market.fx_up:
                    return pd.DataFrame()
                n = {"5d": 5, "1mo": 21, "3mo": 63, "6mo": 126, "1y": 252, "2y": 504, "3y": 756}.get(period, 1300)
                return history(symbol).tail(n)

            def __getattr__(self, name):
                if name.startswith("__"):
                    raise AttributeError(name)
                return pd.DataFrame()

        return T()

    def download(self, tickers, **kw):
        frames = {t: history(t)["Close"].tz_localize(None) for t in tickers if not history(t).empty}
        return pd.concat({"Close": pd.DataFrame(frames)}, axis=1) if frames else pd.DataFrame()

    def yahoo_get(self, url, params=None, **kw):
        if not self.series_up:
            raise ConnectionError("offline")
        point = {"asOfDate": "2025-12-31", "currencyCode": PROFILE[params["symbol"]]["fin"]}
        body = {"timeseries": {"result": [{"annualNetIncome": [None, point]}]}}
        return type("Response", (), {"json": lambda self: body})()

    def offline(self, *a, **kw):
        raise ConnectionError("offline")

    def urlopen(self, req, timeout=None, **kw):
        url = req if isinstance(req, str) else req.full_url
        self.calls.append(("http", url))
        if self.sec_up and "company_tickers" in url:
            return _resp({"0": {"cik_str": 320193, "ticker": "AAPL", "title": "Apple Inc."}})
        if self.sec_up and "companyfacts" in url:
            return _resp(sec_facts())
        raise urllib.error.URLError("offline")


def _resp(payload):
    class R(io.BytesIO):
        def __enter__(self):
            return self

        def __exit__(self, *a):
            return False
    return R(json.dumps(payload).encode())


def sec_facts():
    """Six 10-K years with the quirks real company facts have: a revenue tag that
    was switched part-way, a cover-page share count dated after year end, and
    quarterly values sitting in the same list as annual ones."""
    rev = {2021: 365.817e9, **AAPL_REV}
    ni = {2021: 94.680e9, **AAPL_NI}
    shares = {y: 16.0e9 for y in rev}

    def dur(vals, unit="USD"):
        rows = []
        for y, v in vals.items():
            rows.append({"start": f"{y-1}-10-01", "end": f"{y}-09-30", "val": v, "form": "10-K", "filed": f"{y}-11-01"})
            rows.append({"start": f"{y}-07-01", "end": f"{y}-09-30", "val": v / 4, "form": "10-K", "filed": f"{y}-11-01"})
        return {"units": {unit: rows}}

    def inst(vals, unit="USD", mmdd="09-30"):
        return {"units": {unit: [{"end": f"{y}-{mmdd}", "val": v, "form": "10-K", "filed": f"{y}-11-01"}
                                 for y, v in vals.items()]}}

    old = {y: v for y, v in rev.items() if y <= 2022}
    new = {y: v for y, v in rev.items() if y > 2022}
    f = lambda k, src=rev: {y: v * k for y, v in src.items()}
    return {"facts": {
        "us-gaap": {
            "RevenueFromContractWithCustomerExcludingAssessedTax": dur(new), "Revenues": dur(old),
            "CostOfGoodsAndServicesSold": dur(f(.53)), "GrossProfit": dur(f(.47)),
            "OperatingIncomeLoss": dur(f(.32)), "NetIncomeLoss": dur(ni),
            "EarningsPerShareDiluted": dur({y: v / 16e9 for y, v in ni.items()}, "USD/shares"),
            "WeightedAverageNumberOfDilutedSharesOutstanding": dur(shares, "shares"),
            "Assets": inst(f(.9)), "Liabilities": inst(f(.7)), "StockholdersEquity": inst(f(.2)),
            "CashAndCashEquivalentsAtCarryingValue": inst(f(.1)), "AssetsCurrent": inst(f(.35)),
            "LiabilitiesCurrent": inst(f(.33)),
            "NetCashProvidedByUsedInOperatingActivities": dur(f(1.15, ni)),
            "PaymentsToAcquirePropertyPlantAndEquipment": dur(f(.03)),
            "PaymentsOfDividends": dur(f(.15, ni)), "PaymentsForRepurchaseOfCommonStock": dur(f(.7, ni))},
        "dei": {"EntityCommonStockSharesOutstanding": inst(shares, "shares", "10-17")}}}


@pytest.fixture
def market(monkeypatch):
    import streamlit as st
    import urllib.request
    import yfinance as yf
    from yfinance.data import YfData
    m = FakeMarket()
    monkeypatch.setattr(yf, "Ticker", m.ticker)
    monkeypatch.setattr(yf, "download", m.download)
    monkeypatch.setattr(YfData, "get", m.yahoo_get)
    monkeypatch.setattr(yf, "Search", m.offline)
    monkeypatch.setattr(yf, "Lookup", m.offline)
    monkeypatch.setattr(urllib.request, "urlopen", m.urlopen)
    st.cache_data.clear()
    yield m
    st.cache_data.clear()


@pytest.fixture
def run(market):
    from streamlit.testing.v1 import AppTest

    def _run(ticker="AAPL", view="Financial Statements", **state):
        at = AppTest.from_file(APP, default_timeout=120)
        at.query_params["ticker"] = ticker
        at.query_params["view"] = view
        for k, v in state.items():
            at.session_state[k] = v
        return at.run()
    return _run
