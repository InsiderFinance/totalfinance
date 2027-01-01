# Trade costs, market-maker quotes and position odds (`@totalfinance/risk`)

> Status: in review. Authorized 2027-01-01 by the maintainer. Each calculation is built from the
> original source it cites.

## Outcome

Four questions a trader asks that no export answers today:

| Question                                                    | Function                  |
| ----------------------------------------------------------- | ------------------------- |
| What did this order really cost me?                         | `implementationShortfall` |
| How far must the stock move today to pay for my theta?      | `gammaThetaBreakeven`     |
| With my win rate and bet size, what are the odds I blow up? | `riskOfRuin`              |
| Where should a market maker quote when inventory builds up? | `marketMakingQuotes`      |

All four live in `@totalfinance/risk`, take one named object, return the standard `Computed` envelope
(`value`, `assumptions`, `diagnostics`) and read nothing the caller did not pass in.

## What already existed

- `marketImpact` **predicts** a cost from size and volume. Nothing measured the cost of a finished
  order: `reconcileExecution` matches fills to a plan, and the backtester charges assumed slippage.
- `explainPnl` splits a **given** move into gamma and theta. It does not solve for the move that
  makes them cancel. `expectedMoveFromImpliedVolatility` needs one implied volatility, which a
  multi-leg position does not have.
- `kellyBet` reports the chance of a drawdown at the size **it** recommends, over an unlimited
  horizon, in a continuous approximation. It cannot answer "at my size, over my next 100 trades", or
  "do I reach +10% before −10%".
- `microprice` and `bookImbalance` read a book. Nothing suggested a quote.

## Non-goals

- No estimator for the market maker's fill-rate decay or risk aversion. Both are inputs.
- No trailing (peak-to-trough) loss limit in `riskOfRuin`. The limit is measured from starting capital.
- No zero or negative prices in `implementationShortfall`: a signed broker export would otherwise be
  read as a price. Net-credit spreads need per-leg measurement.
- No new warning or error codes, subpath, MCP tool or workflow operation.

## Decisions

### D1. `implementationShortfall`

Source: Perold, A. F. (1988), "The Implementation Shortfall: Paper versus Reality", _Journal of
Portfolio Management_ 14(3), 4–9. The two-part identity below is equation (6) of Hendershott, Jones
and Menkveld, "Implementation Shortfall with Transitory Price Effects" (2013), which follows
Perold's Appendix B.

With `side = +1` for a buy and `−1` for a sell:

```
execution   = side · Σ (fill − decision) · quantity
opportunity = side · (closing − decision) · unfilled
total       = execution + opportunity + fees
```

- A positive number is always a cost, for buys and sells.
- `arrivalPrice` is optional. With it, `execution` also splits into `delay`
  (`side · (arrival − decision) · filled`) and `trading` (`side · Σ (fill − arrival) · quantity`),
  which add back to `execution`. Without it the two fields are absent, not zero.
- `closingPrice` is required when any quantity is unfilled, because the missed part has no cost
  without it. It is refused as missing, never assumed to be the last fill.
- `totalBasisPoints` divides by the paper trade, `decision · orderQuantity · multiplier`.
  `costPerUnit` divides by `orderQuantity · multiplier`.
- `multiplier` defaults to 1 and `fees` to 0. Both are echoed in `assumptions`.
- Fills above the order quantity are refused.
- To measure against VWAP or TWAP, pass that price as `decisionPrice`.

### D2. `gammaThetaBreakeven`

Source: the delta-hedged relation in Hull, _Options, Futures, and Other Derivatives_, chapter "The
Greek Letters": over a short time a delta-neutral position earns `Θ·Δt + ½·Γ·ΔS²`.

```
breakevenMove       = √(−2 · theta · holdingDays / gamma)
breakevenVolatility = √(−2 · theta · 365 / gamma) / spot
expectedPnl         = holdingDays · (theta + ½ · gamma · spot² · realizedVolatility² / 365)
```

- `gamma` is per $1 and `theta` per **calendar day**, the units every TotalFinance pricer and position
  reports. Position totals and per-share Greeks both work. The P&L comes back in the same basis.
- `holdingDays` is in calendar days and defaults to 1, echoed.
- `expectedPnl` is present only when `realizedVolatility` is supplied.
- `profitsWhen` says which side of the breakeven wins: `'realized-above-breakeven'` for long gamma
  and `'realized-below-breakeven'` for short gamma.
- When gamma is zero, or gamma and theta have the same sign, no move makes them cancel. The three
  breakeven fields are `null` with a warning that says why. Short gamma with zero theta breaks even
  only if nothing moves, so its `profitsWhen` is `null` with the same warning.
- For a European option with a zero rate and no dividends, `breakevenVolatility` is exactly its implied
  volatility. That identity is a test. Interest is not modelled: with a rate, a pricer's theta includes
  it, and the documentation says how far that moves the answer and how to remove it.
- `expectedPnl` spreads volatility evenly over calendar days, the basis theta is quoted on.

### D3. `riskOfRuin`

Source: Feller, _An Introduction to Probability Theory and Its Applications_, volume I, 3rd edition
(1968), chapter XIV, "The classical ruin problem".

- Each trade wins `riskPerTrade · winAmount` with probability `winProbability`, and otherwise loses
  `riskPerTrade`. Trades are independent.
- `sizing` is required because it changes the answer: `'fixed-fraction'` risks a fraction of
  current capital, `'fixed-amount'` the same fraction of starting capital every time.
- The result is **exact**, not simulated: the probability of every win count is carried forward one
  trade at a time, and paths leave when they touch a limit.
- `lossLimit` is the fraction of starting capital whose loss counts as ruin. `profitTarget` is
  optional. With it, trading stops at the first limit reached and the result adds
  `targetProbability`. `unresolvedProbability` is the rest. The three add to 1.
- `expectedTradeCount` is the expected number of trades placed before a limit or `tradeCount`.
- `consecutiveLossesToRuin` is the losing streak from the start that reaches the limit, or `null`
  with a warning when no streak can.
- A limit counts as touched within a relative tolerance of 1e-9, so ten 1% losses reach a 10% limit
  despite binary rounding.
- `tradeCount` is a safe integer up to 10,000. Work grows with its square.

### D4. `marketMakingQuotes`

Source: Avellaneda, M. and Stoikov, S. (2008), "High-frequency trading in a limit order book",
_Quantitative Finance_ 8(3), 217–224, equations (29) and (30).

```
variance         = (midPrice · volatility)² · timeRemainingYears
reservationPrice = midPrice − inventory · riskAversion · variance
spread           = riskAversion · variance + (2 / riskAversion) · ln(1 + riskAversion / fillRateDecay)
```

- The paper states volatility in price units. This function takes the library's annualized decimal
  `volatility` and converts it, so one field keeps one meaning across the library.
- `inventory` is signed. `riskAversion` is per unit of currency and `fillRateDecay` is how fast
  fills fall off per unit of price distance. Both must be positive.
- A quote that crosses the mid would take liquidity instead of providing it. It is returned
  unchanged with a warning. So is a bid at or below zero.

## Evidence

| Calculation               | Independent values                                                                                                                                                        |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `implementationShortfall` | The 10,000-share order in Hasbrouck's trading-cost notes (NYU Stern, 2015): $0.032 a share. A partial fill with delay, fees and a missed part, by hand.                   |
| `gammaThetaBreakeven`     | The implied-volatility identity, with Greeks from a separate Python implementation. Hull's −10,000 gamma example. The average profit of a hedged option repriced in full. |
| `riskOfRuin`              | Feller's closed form for the classical ruin problem. Every path written out for short horizons.                                                                           |
| `marketMakingQuotes`      | The average spreads the paper reports in tables 1–3: 1.49, 1.35 and 3.02.                                                                                                 |

Generated reference values come from `tools/golden/generate_trade_risk.py`, which imports nothing from
TotalFinance. The committed JSON means CI needs no Python.

## Slices

1. Source, exports, unit tests and reference values for the four functions.
2. Manifest rows, validation roster, first-touch fixtures and count semantics.
3. Guide, docs-site domain page and changeset.
4. Derived artifacts, once, and any size ceiling moved from a measurement.

## Exit gate

- [x] Every independent value above is asserted in a test.
- [x] Edge cases: nothing filled, overfill, missing closing price, same-sign Greeks, zero gamma,
      unreachable ruin, limits hit exactly, zero inventory, quotes across the mid.
- [x] First-touch, contract, naming, declaration and bundle gates pass.
- [ ] Hosted CI is green on the pull request head.
