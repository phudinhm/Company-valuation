"""Every module must render, and the numbers that were once wrong must stay right."""
import re
import sys
import types

import numpy as np
import pandas as pd
import pytest

from conftest import APP, FX_USD, PROFILE, REVENUE

VIEWS = re.findall(r'^(?:el)?if view == "([^"]+)"', open(APP).read(), flags=re.M)


def page(at):
    return re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", " ".join(m.value for m in at.markdown)))


@pytest.fixture
def app(market, monkeypatch):
    """The script's data and analytics layers as a module, without its pages."""
    source = open(APP).read()
    module = types.ModuleType("app_under_test")
    monkeypatch.setitem(sys.modules, module.__name__, module)
    exec(compile(source[:source.index("# 5. UI COMPONENT LIBRARY")], APP, "exec"), module.__dict__)
    return module


# --- rendering ---------------------------------------------------------------

@pytest.mark.parametrize("ticker", ["AAPL", "TSM", "ULVR.L"])
@pytest.mark.parametrize("view", VIEWS)
def test_module_renders(run, view, ticker):
    assert not run(ticker, view).exception


@pytest.mark.parametrize("stmt_view", ["Reported", "Common size", "Growth"])
@pytest.mark.parametrize("basis", ["Annual", "Quarterly", "TTM"])
def test_statements_render_on_every_basis(run, basis, stmt_view):
    at = run(basis_sel=basis, stmt_view=stmt_view)
    assert not at.exception


# --- income statement --------------------------------------------------------

def income(at):
    return at.dataframe[0].value


def test_income_statement_shows_five_years(run):
    table = income(run("AAPL"))
    assert list(table.columns) == ["FY2026", "FY2025", "FY2024", "FY2023", "FY2022", "Latest change"]
    assert table.loc["Total Revenue"].iloc[:5].tolist() == [478834, 416161, 391035, 383285, 394328]
    assert table.loc["Net Income", "FY2022"] == 99803
    assert table.loc["Net margin", "FY2026"] == pytest.approx(132.175 / 478.834 * 100)


def test_income_statement_survives_yahoo_returning_nothing(run, market):
    market.empty = {"income_stmt"}
    table = income(run("AAPL"))
    assert table.loc["Total Revenue"].iloc[:5].notna().all()


def test_failed_income_statement_is_explained_and_retried(run, market, app):
    market.empty, market.sec_up = {"income_stmt"}, False
    assert "No annual income statement came back" in page(run("AAPL"))
    market.empty = set()
    clock = app.datetime.now().timestamp() + app.STATEMENT_RETRY_SECONDS

    class Later(app.datetime):
        @classmethod
        def now(cls, tz=None):
            return cls.fromtimestamp(clock, tz)
    app.datetime = Later
    assert len(app.load_statements("AAPL")["inc"]) == 4


def test_short_history_says_why(run):
    captions = " ".join(c.value for c in run("SAP.DE").caption)
    assert "4 of 5 years are available" in captions and "US-listed companies only" in captions


# --- SEC parsing -------------------------------------------------------------

def fact(end, val, start=None, filed="2030-01-01", form="10-K"):
    return {"end": end, "val": val, "form": form, "filed": filed, **({"start": start} if start else {})}


def facts(tag, rows, unit="USD"):
    return {"facts": {"us-gaap": {tag: {"units": {unit: rows}}}}}


def test_sec_eps_and_shares_are_restated_for_later_splits(app):
    splits = ((pd.Timestamp("2024-06-10"), 10.0),)
    rows = [fact("2022-01-30", 3.85, "2021-02-01", filed="2024-02-21"),
            fact("2025-01-26", 2.94, "2024-01-29", filed="2025-02-26")]
    eps = app._sec_series(facts("EPS", rows, "USD/shares"), ["EPS"], False, False, "USD", splits)
    assert eps.tolist() == pytest.approx([0.385, 2.94])
    shares = app._sec_series(facts("S", rows, "shares"), ["S"], False, False, "USD", splits)
    assert shares.tolist() == pytest.approx([38.5, 2.94])


def test_sec_ignores_dollar_convenience_translation(app):
    f = {"facts": {"ifrs-full": {"Revenue": {"units": {
        "TWD": [fact("2024-12-31", 2894e9, "2024-01-01", form="20-F")],
        "USD": [fact("2024-12-31", 88e9, "2024-01-01", form="20-F")]}}}}}
    assert app._sec_series(f, ["Revenue"], False, False, "TWD").tolist() == [2894e9]


def test_sec_quarters_come_from_cumulative_filings(app):
    rows = [fact("2025-03-31", 10, "2025-01-01", form="10-Q"), fact("2025-06-30", 25, "2025-01-01", form="10-Q"),
            fact("2025-09-30", 45, "2025-01-01", form="10-Q"), fact("2025-12-31", 70, "2025-01-01")]
    assert app._sec_series(facts("OCF", rows), ["OCF"], False, True).tolist() == [10, 15, 20, 25]


def test_payments_from_filings_are_outflows(app):
    cf = app.load_sec_statements("AAPL")["cf"]
    for name in ("Capital Expenditure", "Cash Dividends Paid", "Repurchase Of Capital Stock"):
        assert (cf[name] < 0).all()


# --- merging and labels ------------------------------------------------------

def test_merge_matches_52_53_week_years_by_date(app):
    yahoo = pd.DataFrame({"Total Revenue": [2.0, 3.0]}, index=pd.to_datetime(["2023-12-31", "2024-12-29"]))
    sec = pd.DataFrame({"Total Revenue": [1.0, 9.0], "R&D": [0.1, 0.2]},
                       index=pd.to_datetime(["2023-01-01", "2023-12-31"]))
    merged = app._merge_statements(yahoo, sec)
    assert merged["Total Revenue"].tolist() == [1.0, 2.0, 3.0]          # Yahoo is never overwritten
    assert merged["R&D"].iloc[1] == 0.2                                 # but its blanks are filled
    assert [app.fiscal_year(d) for d in merged.index] == [2022, 2023, 2024]


def quarters(ends, **cols):
    return pd.DataFrame(cols, index=pd.to_datetime(ends))


def test_ttm_needs_four_consecutive_quarters(app):
    ends = ["2025-03-31", "2025-06-30", "2025-09-30", "2025-12-31"]
    q = quarters(ends, **{"Total Revenue": [1.0, 2, 3, 4], "Diluted Average Shares": [9.0, 9, 9, 8]})
    ttm = app.ttm_from_quarters(q)
    assert ttm["Total Revenue"].iloc[0] == 10 and ttm["Diluted Average Shares"].iloc[0] == 8
    assert app.ttm_from_quarters(q.iloc[:3]).empty
    assert app.ttm_from_quarters(quarters(["2024-12-31", *ends[1:]], **{"Total Revenue": [1.0, 2, 3, 4]})).empty


# --- currency ----------------------------------------------------------------

def test_adr_statements_are_in_the_trading_currency(app):
    co = app.Company("TSM")
    rate = FX_USD["TWD"]
    revenue = REVENUE["TSM"] * 1.05
    assert (co.currency, co.reporting_currency) == ("USD", "TWD")
    assert co.inc["Total Revenue"].iloc[-1] == pytest.approx(revenue * rate)
    assert co.net_debt == pytest.approx(revenue * .14 * rate)
    assert co.info["enterpriseValue"] == pytest.approx(300 * 5.186e9 + revenue * .14 * rate)


def test_london_prices_are_in_pounds(app):
    co = app.Company("ULVR.L")
    assert (co.currency, co.price) == ("GBP", 45.0)
    assert co.market_cap == pytest.approx(co.price * co.shares)
    assert co.history("1y")["Close"].iloc[-1] == pytest.approx(45.0)
    assert co.info["priceToBook"] == pytest.approx(co.market_cap / (63e9 * .2))


def test_missing_rate_is_never_one_to_one(app, market):
    market.fx_up = False
    assert app.load_comparables(("SAP.DE",), "USD")["Price"].isna().all()
    assert app.load_leaderboard(("SAP.DE",), "USD", "2026-01-05").empty
    assert app.Company("TSM").statement_fx is None


def test_missing_statement_rate_warns(run, market):
    market.fx_up = False
    assert any("files its accounts in TWD" in w.value for w in run("TSM", "Intrinsic Valuation").warning)


def test_peer_multiples_do_not_mix_currencies(app):
    row = app.load_comparables(("TSM", "ULVR.L"), "USD")
    revenue = REVENUE["TSM"] * 1.05 * FX_USD["TWD"]
    assert row.loc["TSM", "EV/Sales"] == pytest.approx((300 * 5.186e9 + revenue * .14) / revenue)
    assert row.loc["ULVR.L", "Price"] == pytest.approx(45 * 1.25)
    assert row.loc["ULVR.L", "Market Cap"] == pytest.approx(45 * 1.25 * PROFILE["ULVR.L"]["shares"])


# --- engines -----------------------------------------------------------------

def test_dcf_matches_hand_calculation_and_refuses_cash_burn(app):
    got = app.Valuation.dcf(100, .10, 1, .05, .10, .02, 50, 10, years2=1)
    flows = [110, 115.5]
    ev = 110 / 1.1 + 115.5 / 1.21 + 115.5 * 1.02 / .08 / 1.21
    assert got["projected_fcf"] == pytest.approx(flows)
    assert got["fair_value"] == pytest.approx((ev - 50) / 10)
    assert app.Valuation.dcf(-100, .10, 5, .05, .10, .02, 50, 10) is None


def test_altman_is_blank_for_banks_not_distressed(app):
    bank = pd.Series({"Total Assets": 100.0, "Total Liabilities Net Minority Interest": 90.0,
                      "Current Assets": np.nan, "Current Liabilities": np.nan})
    assert app.Scoring.altman_z(bank, pd.Series({"Total Revenue": 10.0, "EBIT": np.nan}), 50.0) is None


def test_debt_on_negative_ebitda_is_not_rewarded(app):
    assert app.debt_multiple(100.0, -50.0) is None
    assert app.debt_without_earnings(100.0, -50.0) and not app.debt_without_earnings(-100.0, -50.0)
    co = app.Company("AAPL")
    co.info["ebitda"] = co.info["enterpriseToEbitda"] = -1e9
    health = {d[0]: d[2] for p in app.build_scorecard(co, {})["pillars"] for d in p.drivers}
    assert health["Net debt / EBITDA"] == 0.0 and health["EV/EBITDA"] is None


def test_cagr_uses_dates_not_row_count(app):
    s = pd.Series([100.0, 146.41], index=pd.to_datetime(["2021-12-31", "2025-12-31"]))
    growth, years = app.series_cagr(s)
    assert growth == pytest.approx(.10) and years == 4


def test_negative_price_sign_precedes_symbol(app):
    assert app.Fmt.price(-1.234) == "-$1.23"


# --- simulator and portfolio -------------------------------------------------

def test_portfolio_cost_is_converted_like_the_price(run):
    at = run("AAPL", "Portfolio", currency_mode="USD")
    holdings = next(d.value for d in at.dataframe if "Gain %" in d.value.columns)
    assert holdings.loc["SAP.DE", "Value"] == pytest.approx(60 * 240 * 1.10)
    assert holdings.loc["SAP.DE", "Gain %"] == pytest.approx((240 / 120 - 1) * 100)


def test_simulator_annualises_contributions_by_date(run):
    at = run("AAPL", "Investment Simulator")
    lump = page(at)
    monthly = next(n for n in at.number_input if n.label.startswith("Added every month"))
    contributing = page(monthly.set_value(1000.0).run())

    def grab(text, label):
        return float(re.search(label + r".*?(-?[\d.]+)%", text).group(1))
    assert grab(lump, "Deepest fall along the way") == grab(contributing, "Deepest fall along the way")
    assert grab(lump, "Annualised return") != grab(contributing, "Annualised return")


def test_lines_yahoo_renamed_are_restored(app):
    end = pd.Timestamp("2026-09-30")
    inc = pd.DataFrame({"Operating Revenue": [100.0], "EBIT": [30.0], "Reconciled Depreciation": [5.0],
                        "EBITDA": [np.nan]}, index=[end])
    out = app._restore_missing_lines(inc)
    assert out.loc[end, "Total Revenue"] == 100.0
    assert out.loc[end, "EBITDA"] == 35.0
    kept = app._restore_missing_lines(inc.assign(**{"Total Revenue": 101.0, "EBITDA": 36.0}))
    assert list(kept.loc[end, ["Total Revenue", "EBITDA"]]) == [101.0, 36.0]


def test_sec_key_comes_from_filing_links_without_a_contact(app, market, monkeypatch):
    monkeypatch.delenv("SEC_CONTACT", raising=False)
    assert app._sec_cik("AAPL") == "CIK0000320193"
    market.sec_links = {}
    app._sec_cik.clear()
    assert app._sec_cik("AAPL") is None
    assert not any("company_tickers" in str(url) for _, url in market.calls)
    monkeypatch.setenv("SEC_CONTACT", "ops@example.com")
    app._sec_cik.clear()
    assert app._sec_cik("AAPL") == "CIK0000320193"


def test_filings_per_ordinary_share_are_restated_per_adr(app):
    d = [pd.Timestamp(f"{y}-12-31") for y in (2021, 2022, 2023)]
    yahoo = pd.DataFrame({"Diluted EPS": [196.0, 164.25]}, index=d[1:])
    sec = pd.DataFrame({"Diluted EPS": [23.0, 39.2, 32.85]}, index=d)
    assert app._merge_statements(yahoo, sec)["Diluted EPS"].tolist() == pytest.approx([115.0, 196.0, 164.25])
    # an ordinary restatement in one year is not a share-basis difference
    sec.loc[d[1], "Diluted EPS"] = 150.0
    sec.loc[d[2], "Diluted EPS"] = 164.25
    assert app._merge_statements(yahoo, sec)["Diluted EPS"].iloc[0] == 23.0


def test_filing_currency_survives_a_quote_outage(app, market):
    market.quote_up = False
    assert app.statement_currency("TSM") == "TWD"
    market.series_up = False
    app._filing_currency.clear()
    assert app.statement_currency("TSM") is None      # unknown, not assumed


def test_unknown_filing_currency_is_flagged_on_the_page(run, market):
    market.quote_up = market.series_up = False
    at = run("TSM")
    assert not at.exception
    assert any("did not say which currency" in w.value for w in at.warning)
