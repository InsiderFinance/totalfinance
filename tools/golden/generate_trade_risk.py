#!/usr/bin/env python3
"""
Reference values for the trade-cost, gamma/theta, risk-of-ruin and market-maker functions in
`@totalfinance/risk`, for `packages/risk/test/trade-risk-golden.test.ts`.

Every expected value comes from this file and NONE from TotalFinance. Each is worked out a different
way from the library where one exists:

  implementationShortfall  exact fractions, as paper portfolio value minus real portfolio value
                           (Perold's definition), not the cost formula the library sums
  gammaThetaBreakeven      textbook Black-Scholes Greeks with no rates or dividends, whose breakeven
                           volatility must be the volatility they were priced at, and the average
                           one-day profit of a delta-hedged option repriced in full at every price
  riskOfRuin               every possible path written out and added up as exact fractions, and
                           Feller's closed form for the classical ruin problem
  marketMakingQuotes       equations (29) and (30) of Avellaneda and Stoikov (2008) at 50 digits

Only the Python standard library is used. Reproduce (writes the file, then formats it with the
repository's pinned Prettier, so an unchanged generator leaves the committed file byte-identical):

    python3 tools/golden/generate_trade_risk.py

Output (committed, so CI needs no Python):
  packages/risk/test/fixtures/trade-risk-golden.json
"""

from __future__ import annotations

import itertools
import json
import math
import os
import subprocess
from decimal import Decimal, getcontext
from fractions import Fraction

getcontext().prec = 50

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "packages", "risk", "test", "fixtures", "trade-risk-golden.json")
PRETTIER = os.path.join(ROOT, "node_modules", ".bin", "prettier")


# --------------------------------------------------------------------------- implementation shortfall


def shortfall_case(name, source, side, decision, quantity, fills, closing=None, fees="0", multiplier="1"):
    """Paper portfolio profit minus real portfolio profit, both marked at the same final price."""
    sign = 1 if side == "buy" else -1
    decision_f = Fraction(decision)
    quantity_f = Fraction(quantity)
    multiplier_f = Fraction(multiplier)
    filled = [(Fraction(price), Fraction(size)) for price, size in fills]
    # Any final price gives the same answer when the order filled in full, so mark at the decision.
    mark = Fraction(closing) if closing is not None else decision_f
    paper = sign * (mark - decision_f) * quantity_f
    real = sum(sign * (mark - price) * size for price, size in filled)
    total = (paper - real) * multiplier_f + Fraction(fees)
    value = {
        "total": float(total),
        "totalBasisPoints": float(total / (decision_f * quantity_f * multiplier_f) * 10_000),
        "costPerUnit": float(total / (quantity_f * multiplier_f)),
    }
    data = {
        "side": side,
        "decisionPrice": float(decision_f),
        "orderQuantity": float(quantity_f),
        "fills": [{"price": float(price), "quantity": float(size)} for price, size in filled],
    }
    if closing is not None:
        data["closingPrice"] = float(Fraction(closing))
    if fees != "0":
        data["fees"] = float(Fraction(fees))
    if multiplier != "1":
        data["multiplier"] = float(multiplier_f)
    return {"name": name, "source": source, "input": data, "value": value}


SHORTFALL = [
    shortfall_case(
        "the 10,000-share order in Hasbrouck's notes",
        "Hasbrouck, Trading costs (NYU Stern, 2015): $0.032 a share",
        "buy",
        "20.035",
        "10000",
        [("20.05", "3000"), ("20.06", "2000"), ("20.08", "5000")],
    ),
    shortfall_case(
        "a buy that only partly filled before the price ran away",
        "paper minus real portfolio",
        "buy",
        "10.00",
        "1000",
        [("10.07", "700")],
        closing="10.08",
        fees="14",
    ),
    shortfall_case(
        "a sell that only partly filled before the price fell",
        "paper minus real portfolio",
        "sell",
        "50.00",
        "400",
        [("49.90", "100"), ("49.75", "150")],
        closing="48.50",
        fees="3.25",
    ),
    shortfall_case(
        "ten option contracts that filled better than the decision price",
        "paper minus real portfolio",
        "sell",
        "2.50",
        "10",
        [("2.55", "4"), ("2.60", "6")],
        fees="6.5",
        multiplier="100",
    ),
]


# --------------------------------------------------------------------------------- gamma and theta


def normal_cdf(x):
    return 0.5 * math.erfc(-x / math.sqrt(2.0))


def normal_pdf(x):
    return math.exp(-0.5 * x * x) / math.sqrt(2.0 * math.pi)


def call_price(spot, strike, years, volatility):
    """Black-Scholes call with no rates and no dividends."""
    spread = volatility * math.sqrt(years)
    d1 = (math.log(spot / strike) + 0.5 * spread * spread) / spread
    return spot * normal_cdf(d1) - strike * normal_cdf(d1 - spread)


def call_greeks(spot, strike, years, volatility):
    spread = volatility * math.sqrt(years)
    d1 = (math.log(spot / strike) + 0.5 * spread * spread) / spread
    return {
        "delta": normal_cdf(d1),
        "gamma": normal_pdf(d1) / (spot * spread),
        # A year of decay over 365: per calendar day.
        "theta": -spot * normal_pdf(d1) * volatility / (2.0 * math.sqrt(years)) / 365.0,
    }


def average_hedged_profit(spot, strike, years, volatility, realized, days, steps=20_001):
    """Average profit of one long call hedged once, repriced in full at every ending price."""
    delta = call_greeks(spot, strike, years, volatility)["delta"]
    start = call_price(spot, strike, years, volatility)
    elapsed = days / 365.0
    spread = realized * math.sqrt(elapsed)
    low, high = -10.0, 10.0
    width = (high - low) / (steps - 1)
    total = 0.0
    for i in range(steps):
        z = low + i * width
        end = spot * math.exp(-0.5 * spread * spread + spread * z)
        profit = call_price(end, strike, years - elapsed, volatility) - start - delta * (end - spot)
        weight = 0.5 if i in (0, steps - 1) else 1.0
        total += weight * profit * normal_pdf(z) * width
    return total


def greeks_case(spot, strike, days_to_expiry, volatility, realized):
    years = days_to_expiry / 365.0
    greeks = call_greeks(spot, strike, years, volatility)
    return {
        "input": {
            "spot": spot,
            "gamma": greeks["gamma"],
            "theta": greeks["theta"],
            "realizedVolatility": realized,
        },
        "pricedAtVolatility": volatility,
        "averageHedgedProfit": average_hedged_profit(
            spot, strike, years, volatility, realized, days=1.0
        ),
    }


GREEKS = [
    greeks_case(100.0, 100.0, 30.0, 0.30, 0.45),
    greeks_case(100.0, 100.0, 30.0, 0.30, 0.15),
    greeks_case(450.0, 470.0, 60.0, 0.18, 0.25),
    greeks_case(25.0, 22.0, 90.0, 0.65, 0.40),
]


# ------------------------------------------------------------------------------------ risk of ruin


def enumerate_paths(win, payoff, risk, sizing, trades, loss_limit, target=None):
    """Add up every sequence of wins and losses, stopping each at the first limit it touches."""
    win_f, payoff_f, risk_f = Fraction(win), Fraction(payoff), Fraction(risk)
    floor = 1 - Fraction(loss_limit)
    ceiling = None if target is None else 1 + Fraction(target)
    ruin = reached = Fraction(0)
    placed = Fraction(0)
    for path in itertools.product((True, False), repeat=trades):
        capital = Fraction(1)
        weight = Fraction(1)
        stopped_at = None
        for index, won in enumerate(path):
            weight *= win_f if won else 1 - win_f
            if stopped_at is not None:
                continue
            stake = risk_f * (capital if sizing == "fixed-fraction" else 1)
            capital += stake * payoff_f if won else -stake
            if capital <= floor:
                stopped_at = (index + 1, "ruin")
            elif ceiling is not None and capital >= ceiling:
                stopped_at = (index + 1, "target")
        placed += weight * (trades if stopped_at is None else stopped_at[0])
        if stopped_at is not None and stopped_at[1] == "ruin":
            ruin += weight
        elif stopped_at is not None:
            reached += weight
    data = {
        "winProbability": float(win_f),
        "winAmount": float(payoff_f),
        "riskPerTrade": float(risk_f),
        "sizing": sizing,
        "tradeCount": trades,
        "lossLimit": float(Fraction(loss_limit)),
    }
    value = {"ruinProbability": float(ruin)}
    if target is not None:
        data["profitTarget"] = float(Fraction(target))
        value["targetProbability"] = float(reached)
    value["unresolvedProbability"] = float(1 - ruin - reached)
    value["expectedTradeCount"] = float(placed)
    return {"input": data, "value": value}


def classical_ruin(win, capital, goal):
    """Feller, chapter XIV: start with `capital` units, stop at 0 or `goal`, one unit a trade."""
    p = Fraction(win)
    q = 1 - p
    if p == q:
        ruin = 1 - Fraction(capital, goal)
        duration = Fraction(capital * (goal - capital))
    else:
        ratio = q / p
        ruin = (ratio**goal - ratio**capital) / (ratio**goal - 1)
        duration = Fraction(capital) / (q - p) - Fraction(goal) / (q - p) * (
            (1 - ratio**capital) / (1 - ratio**goal)
        )
    return {
        "winProbability": float(p),
        "startingUnits": capital,
        "goalUnits": goal,
        "ruinProbability": float(ruin),
        "expectedTradeCount": float(duration),
    }


RUIN_PATHS = [
    enumerate_paths("0.45", "1.5", "0.1", "fixed-amount", 12, "0.3"),
    enumerate_paths("0.45", "1.5", "0.1", "fixed-fraction", 12, "0.3"),
    enumerate_paths("0.5", "1", "0.1", "fixed-amount", 14, "0.3", "0.2"),
    enumerate_paths("0.35", "2.2", "0.05", "fixed-fraction", 14, "0.15", "0.25"),
    # 1 - 0.9^3: three straight losses land exactly on the limit.
    enumerate_paths("0.6", "0.8", "0.1", "fixed-fraction", 13, "0.271", "0.5"),
    enumerate_paths("0.4", "3", "1", "fixed-fraction", 6, "0.5"),
]

RUIN_CLASSICAL = [
    classical_ruin("0.5", 9, 10),
    classical_ruin("0.45", 9, 10),
    classical_ruin("0.45", 18, 20),
    classical_ruin("0.55", 5, 20),
]


# --------------------------------------------------------------------------------- market-maker quotes


def quote_case(mid, inventory, volatility, years, aversion, decay):
    mid_d, q, sigma = Decimal(mid), Decimal(inventory), Decimal(volatility)
    t, gamma, k = Decimal(years), Decimal(aversion), Decimal(decay)
    variance = (mid_d * sigma) ** 2 * t
    reservation = mid_d - q * gamma * variance
    spread = gamma * variance + (2 / gamma) * (1 + gamma / k).ln()
    return {
        "input": {
            "midPrice": float(mid_d),
            "inventory": float(q),
            "volatility": float(sigma),
            "timeRemainingYears": float(t),
            "riskAversion": float(gamma),
            "fillRateDecay": float(k),
        },
        "value": {
            "reservationPrice": float(reservation),
            "spread": float(spread),
            "bidPrice": float(reservation - spread / 2),
            "askPrice": float(reservation + spread / 2),
        },
    }


QUOTES = [
    quote_case("100", "0", "0.02", "1", "0.1", "1.5"),
    quote_case("100", "3", "0.02", "1", "0.1", "1.5"),
    quote_case("100", "-5", "0.02", "0.25", "0.1", "1.5"),
    quote_case("100", "2", "0.02", "0.5", "1", "1.5"),
    quote_case("412.5", "-1.5", "0.35", "0.0027", "0.02", "40"),
    # A risk aversion small enough that 2/gamma * ln(1 + gamma/k) loses its digits if done directly.
    quote_case("100", "4", "0.02", "1", "0.00000000000001", "1.5"),
]


def main():
    payload = {
        "about": (
            "Reference values for implementationShortfall, gammaThetaBreakeven, riskOfRuin and "
            "marketMakingQuotes, computed outside this library by "
            "tools/golden/generate_trade_risk.py."
        ),
        "implementationShortfall": SHORTFALL,
        "gammaThetaBreakeven": GREEKS,
        "riskOfRuinPaths": RUIN_PATHS,
        "riskOfRuinClassical": RUIN_CLASSICAL,
        "marketMakingQuotes": QUOTES,
    }
    os.makedirs(os.path.dirname(OUT), exist_ok=True)
    with open(OUT, "w", encoding="utf-8") as handle:
        json.dump(payload, handle, indent=2, ensure_ascii=False)
        handle.write("\n")
    subprocess.run([PRETTIER, "--write", OUT], check=True)
    print(f"wrote {os.path.relpath(OUT, ROOT)}")


if __name__ == "__main__":
    main()
