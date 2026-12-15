#!/usr/bin/env python3
"""
Shared gamma-level cases: synthetic option books with the call wall, put wall and zero gamma each
one has, for `packages/structure/test/gamma-levels-cases.test.ts` and any other implementation of
the same rules.

Every expected value comes from this file and NONE from TotalFinance: the textbook
Black–Scholes–Merton gamma in plain binary64 Python, the exposure formula in UNITS, and the
selections in RULES, each written out below. A defect in the library's gamma, exposure sums or
level selection therefore cannot also appear here. Every option book is invented; none is market
data.

Reproduce (writes the file, then formats it with the repository's pinned Prettier, so an unchanged
generator leaves the committed file byte-identical):

    python3 tools/golden/generate_gamma_levels_cases.py

Output (committed, so CI needs no Python):
  packages/structure/test/fixtures/gamma-levels-cases.json

To add a case, append it to CASES, run the generator, and check that the case's description holds
for the levels it prints. Changing a rule changes RULES and the function that applies it together.
"""

from __future__ import annotations

import datetime as dt
import json
import math
import os
import re
import subprocess

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.normpath(os.path.join(HERE, "..", ".."))
OUT = os.path.join(ROOT, "packages", "structure", "test", "fixtures", "gamma-levels-cases.json")
PRETTIER = os.path.join(ROOT, "node_modules", ".bin", "prettier")

ABOUT = (
    "Synthetic option books with the call wall, put wall and zero gamma each one has. Every number "
    "is invented; none is market data. The expected values come from plain Black-Scholes and the "
    "rules below, computed outside this library, so any implementation can be checked against them."
)

RULES = {
    "callWall": (
        "The strike strictly above spot where |callGex| - |putGex| is largest and above zero, "
        "each summed over every expiry at the strike. A tie goes to the lower strike. Null when "
        "there is none."
    ),
    "putWall": (
        "The strike strictly below spot where |putGex| - |callGex| is largest and above zero. "
        "A tie goes to the lower strike. Null when there is none."
    ),
    "gammaFlips": (
        "Every price in the profile where gex changes sign, in either direction, ascending, by "
        "straight-line interpolation between the two profile points around it. A gex of exactly "
        "zero is a flip only between opposite signs."
    ),
    "zeroGamma": (
        "The flip nearest spot, above or below it, where gex is negative below and positive above. "
        "A tie goes to the lower price. Null when there is none."
    ),
}

UNITS = {
    "price": "spot, strike, callWall, putWall, zeroGamma and gammaFlips are prices per share.",
    "time": (
        "Actual/365: calendar days from asOf to 16:00 America/New_York on the expiry date, divided "
        "by 365. asOf is also 16:00 in New York, so every time is a whole number of days."
    ),
    "rates": (
        "riskFreeRate and dividendYield are annual, continuously compounded decimals (0.04 is 4%)."
    ),
    "impliedVolatility": "Annual decimal (0.22 is 22%).",
    "openInterest": "Contracts of 100 shares each.",
    "gamma": (
        "Black-Scholes gamma per share at the case's spot: the change in delta for a move of 1.00 "
        "in spot."
    ),
    "gex": (
        "callGex, putGex and gex are dollars of delta per 1% move in spot: gamma x openInterest x "
        "100 x spot x spot x 0.01, calls positive and puts negative, rounded to the whole dollar."
    ),
    "profile": (
        "Net gex of the whole book at each price from 0.5 to 1.5 times spot, every 0.5% of spot, "
        "with volatility and time held fixed."
    ),
}

# The books. Each option is (strike, expiry, type, openInterest, impliedVolatility). The "ties"
# volatilities are tuned so that two strikes on each side round to the same whole-dollar exposure.
CASES = [
    {
        "name": "ordinary book",
        "description": (
            "Puts outweigh calls below spot and calls outweigh puts above it, over two expiries."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (90, "2026-07-17", "call", 400, 0.27),
            (90, "2026-07-17", "put", 5200, 0.27),
            (95, "2026-07-17", "call", 900, 0.25),
            (95, "2026-07-17", "put", 4100, 0.25),
            (100, "2026-07-17", "call", 2600, 0.23),
            (100, "2026-07-17", "put", 2300, 0.23),
            (105, "2026-07-17", "call", 4300, 0.22),
            (105, "2026-07-17", "put", 700, 0.22),
            (110, "2026-07-17", "call", 5600, 0.22),
            (110, "2026-07-17", "put", 300, 0.22),
            (90, "2026-09-18", "put", 3100, 0.28),
            (100, "2026-09-18", "call", 1900, 0.25),
            (110, "2026-09-18", "call", 2500, 0.23),
        ],
    },
    {
        "name": "several crossings",
        "description": (
            "Net GEX changes sign five times; zero gamma is the nearest change that turns "
            "positive."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (70, "2026-06-26", "put", 3000, 0.3),
            (80, "2026-06-26", "call", 3200, 0.28),
            (90, "2026-06-26", "put", 4200, 0.25),
            (101, "2026-06-26", "call", 5200, 0.22),
            (112, "2026-06-26", "put", 4400, 0.22),
            (125, "2026-06-26", "call", 3500, 0.25),
        ],
    },
    {
        "name": "a nearer crossing in the wrong direction",
        "description": (
            "The sign change nearest spot turns from positive below to negative above, so it is "
            "not zero gamma."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (82, "2026-06-26", "put", 4000, 0.28),
            (92, "2026-06-26", "call", 6000, 0.24),
            (106, "2026-06-26", "put", 5200, 0.22),
            (122, "2026-06-26", "call", 900, 0.24),
            (90, "2026-06-26", "put", 300, 0.25),
            (110, "2026-06-26", "call", 250, 0.22),
        ],
    },
    {
        "name": "a crossing between 20% and 50% away",
        "description": (
            "The only crossing is more than 20% below spot and inside the 50% search range."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (62, "2026-09-18", "put", 2600, 0.34),
            (95, "2026-09-18", "call", 1500, 0.26),
            (95, "2026-09-18", "put", 1900, 0.26),
            (100, "2026-09-18", "call", 4200, 0.25),
            (105, "2026-09-18", "call", 3000, 0.24),
        ],
    },
    {
        "name": "a crossing more than 50% away",
        "description": (
            "Net GEX turns positive only below half of spot, outside the search range, so there "
            "is no zero gamma."
        ),
        "spot": 200,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (40, "2026-09-18", "put", 900, 0.45),
            (160, "2026-09-18", "call", 900, 0.33),
            (190, "2026-09-18", "put", 500, 0.27),
            (200, "2026-09-18", "call", 2200, 0.26),
            (220, "2026-09-18", "call", 1600, 0.25),
        ],
    },
    {
        "name": "calls only",
        "description": "One-sided: a call wall, no put wall, and net GEX positive everywhere.",
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (90, "2026-07-17", "call", 800, 0.25),
            (100, "2026-07-17", "call", 1500, 0.22),
            (105, "2026-07-17", "call", 2400, 0.21),
            (115, "2026-08-21", "call", 1900, 0.22),
        ],
    },
    {
        "name": "puts only",
        "description": "One-sided: a put wall, no call wall, and net GEX negative everywhere.",
        "spot": 400,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.035,
        "dividendYield": 0.0,
        "options": [
            (340, "2026-07-17", "put", 900, 0.3),
            (380, "2026-07-17", "put", 1700, 0.26),
            (400, "2026-07-17", "put", 1200, 0.24),
            (420, "2026-08-21", "put", 600, 0.23),
        ],
    },
    {
        "name": "no put wall, and the only crossing turns negative",
        "description": (
            "Calls outweigh puts at every strike below spot and puts outweigh calls at the far "
            "strikes above it."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (90, "2026-07-17", "call", 2800, 0.25),
            (90, "2026-07-17", "put", 600, 0.25),
            (95, "2026-07-17", "call", 2100, 0.24),
            (95, "2026-07-17", "put", 900, 0.24),
            (102.5, "2026-07-17", "call", 1400, 0.22),
            (102.5, "2026-07-17", "put", 1100, 0.22),
            (110, "2026-07-17", "call", 500, 0.22),
            (110, "2026-07-17", "put", 4600, 0.22),
        ],
    },
    {
        "name": "ties",
        "description": (
            "Two strikes tie on each side, to the whole dollar; the lower strike wins both."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (90, "2026-07-17", "put", 4000, 0.26),
            (95, "2026-07-17", "put", 1700, 0.1640468122),
            (105, "2026-07-17", "call", 3000, 0.22),
            (110, "2026-07-17", "call", 7000, 0.2010693586),
        ],
    },
    {
        "name": "a strike exactly at spot",
        "description": (
            "The largest exposures are at spot itself, which is neither a call wall nor a put "
            "wall."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (90, "2026-07-17", "put", 1300, 0.26),
            (95, "2026-07-17", "put", 500, 0.24),
            (100, "2026-07-17", "call", 9000, 0.22),
            (100, "2026-07-17", "put", 2500, 0.22),
            (105, "2026-07-17", "call", 700, 0.22),
            (110, "2026-07-17", "call", 600, 0.22),
        ],
    },
    {
        "name": "calls and puts offsetting at one strike",
        "description": (
            "The busiest strike on each side nets to zero, so a quieter strike is the wall."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (90, "2026-07-17", "put", 800, 0.26),
            (95, "2026-07-17", "call", 9000, 0.24),
            (95, "2026-07-17", "put", 9000, 0.24),
            (105, "2026-07-17", "call", 9000, 0.22),
            (105, "2026-07-17", "put", 9000, 0.22),
            (110, "2026-07-17", "call", 700, 0.22),
        ],
    },
    {
        "name": "several expiries at one strike",
        "description": (
            "Every expiry at a strike counts together. 105 is call-heavy in its first expiry and "
            "put-heavy in total, so it is not the call wall. No one expiry at 95 is as large as "
            "90, but the three together are, so 95 is the put wall."
        ),
        "spot": 100,
        "asOf": "2026-06-15T16:00:00-04:00",
        "riskFreeRate": 0.04,
        "dividendYield": 0.01,
        "options": [
            (90, "2026-07-17", "put", 2200, 0.26),
            (95, "2026-07-17", "put", 900, 0.24),
            (95, "2026-08-21", "put", 1000, 0.25),
            (95, "2026-09-18", "put", 1100, 0.26),
            (105, "2026-07-17", "call", 2500, 0.22),
            (105, "2026-08-21", "put", 3800, 0.23),
            (110, "2026-07-17", "call", 900, 0.22),
            (110, "2026-08-21", "call", 800, 0.22),
        ],
    },
]

# The profile: 201 prices, 0.5x to 1.5x spot, every 0.5% of spot.
PROFILE_STEPS = 200


def years(as_of: str, expiry: str) -> float:
    """Actual/365 from asOf to the expiry date's 16:00 New York close (UNITS["time"])."""
    if as_of[10:19] != "T16:00:00":
        raise ValueError(f"asOf must be 16:00 New York so every time is whole days: {as_of}")
    days = (dt.date.fromisoformat(expiry) - dt.date.fromisoformat(as_of[:10])).days
    return days / 365


def gamma(spot: float, strike: float, t: float, rate: float, dividend_yield: float, vol: float):
    """Textbook Black–Scholes–Merton gamma: e^(−qT)·φ(d1) / (S·σ·√T)."""
    vol_root_t = vol * math.sqrt(t)
    d1 = (math.log(spot / strike) + (rate - dividend_yield + vol * vol / 2) * t) / vol_root_t
    return (
        math.exp(-dividend_yield * t)
        * math.exp(-d1 * d1 / 2)
        / math.sqrt(2 * math.pi)
        / (spot * vol_root_t)
    )


def number(value: float):
    """A whole-number price as an integer, so 50.0 is written 50."""
    return int(value) if float(value).is_integer() else value


def gex(case: dict, option: tuple, at: float) -> float:
    """One option's signed exposure (UNITS["gex"]) if the underlying traded at `at`, unrounded."""
    strike, expiry, kind, open_interest, vol = option
    t = years(case["asOf"], expiry)
    g = gamma(at, strike, t, case["riskFreeRate"], case["dividendYield"], vol)
    sign = 1 if kind == "call" else -1
    return sign * g * open_interest * 100 * at * at * 0.01


def by_strike(case: dict) -> list[dict]:
    """Call and put exposure at each strike, every expiry summed, strikes ascending, rounded."""
    rows = []
    for strike in sorted({option[0] for option in case["options"]}):
        at = [option for option in case["options"] if option[0] == strike]
        calls = sum(gex(case, option, case["spot"]) for option in at if option[2] == "call")
        puts = sum(gex(case, option, case["spot"]) for option in at if option[2] == "put")
        rows.append({"strike": strike, "callGex": round(calls), "putGex": round(puts)})
    return rows


def profile(case: dict) -> list[dict]:
    """UNITS["profile"]: net exposure at each price of the sweep, rounded."""
    points = []
    for i in range(PROFILE_STEPS + 1):
        at = case["spot"] * (PROFILE_STEPS / 2 + i) / PROFILE_STEPS
        net = sum(gex(case, option, at) for option in case["options"])
        points.append({"spot": number(at), "gex": round(net)})
    return points


def walls(spot: float, rows: list[dict]) -> tuple:
    """RULES["callWall"] and RULES["putWall"], over strikes ascending (strict, so lower wins)."""
    call_wall = put_wall = None
    most_calls = most_puts = 0
    for row in rows:
        imbalance = abs(row["callGex"]) - abs(row["putGex"])
        if row["strike"] > spot and imbalance > most_calls:
            most_calls, call_wall = imbalance, row["strike"]
        elif row["strike"] < spot and imbalance < most_puts:
            most_puts, put_wall = imbalance, row["strike"]
    return call_wall, put_wall


def flips(spot: float, points: list[dict]) -> tuple:
    """RULES["gammaFlips"] and RULES["zeroGamma"], over the profile's prices ascending."""
    found, zero_gamma = [], None
    before, zero_at = None, None
    for here in points:
        if here["gex"] == 0:
            zero_at = here["spot"] if zero_at is None else zero_at
            continue
        if before is not None and (before["gex"] < 0) != (here["gex"] < 0):
            if zero_at is not None:
                flip = zero_at
            else:
                rise = here["spot"] - before["spot"]
                flip = before["spot"] + (rise * (0 - before["gex"])) / (here["gex"] - before["gex"])
            found.append(flip)
            nearer = zero_gamma is None or abs(flip - spot) < abs(zero_gamma - spot)
            if here["gex"] > 0 and nearer:
                zero_gamma = flip
        before, zero_at = here, None
    return zero_gamma, found


def build_case(case: dict) -> dict:
    rows = by_strike(case)
    points = profile(case)
    call_wall, put_wall = walls(case["spot"], rows)
    zero_gamma, gamma_flips = flips(case["spot"], points)
    expected = {
        "callWall": call_wall,
        "putWall": put_wall,
        "zeroGamma": zero_gamma,
        "gammaFlips": gamma_flips,
    }
    options = []
    for option in case["options"]:
        strike, expiry, kind, open_interest, vol = option
        t = years(case["asOf"], expiry)
        g = gamma(case["spot"], strike, t, case["riskFreeRate"], case["dividendYield"], vol)
        options.append(
            {
                "strike": strike,
                "expiry": expiry,
                "type": kind,
                "openInterest": open_interest,
                "impliedVolatility": vol,
                "gamma": g,
            }
        )
    return {
        "name": case["name"],
        "description": case["description"],
        "spot": case["spot"],
        "asOf": case["asOf"],
        "riskFreeRate": case["riskFreeRate"],
        "dividendYield": case["dividendYield"],
        "options": options,
        "byStrike": [Row(row) for row in rows],
        "profile": [Row(point) for point in points],
        # On one line while it has no flips to list, as the committed file (and its copies) has it.
        "expected": Row(expected) if not gamma_flips else expected,
    }


class Row(dict):
    """An object written on one line: a by-strike or profile row, or a short `expected`."""


def to_json(document: dict) -> str:
    rows: list[str] = []

    def mark(value):
        if isinstance(value, Row):
            rows.append(json.dumps(dict(value)))
            return f"@@row{len(rows) - 1}@@"
        if isinstance(value, dict):
            return {key: mark(item) for key, item in value.items()}
        if isinstance(value, list):
            return [mark(item) for item in value]
        return value

    text = json.dumps(mark(document), indent=2)
    return re.sub(r'"@@row(\d+)@@"', lambda match: rows[int(match.group(1))], text) + "\n"


def main() -> None:
    names = [case["name"] for case in CASES]
    if len(set(names)) != len(names):
        raise ValueError("case names must be unique")
    document = {
        "about": ABOUT,
        "rules": RULES,
        "units": UNITS,
        "cases": [build_case(case) for case in CASES],
    }
    with open(OUT, "w", encoding="utf-8") as file:
        file.write(to_json(document))
    if not os.path.exists(PRETTIER):
        raise SystemExit(f"wrote {OUT}; run `pnpm install`, then format it with {PRETTIER}")
    subprocess.run([PRETTIER, "--write", OUT], check=True, cwd=ROOT)


if __name__ == "__main__":
    main()
