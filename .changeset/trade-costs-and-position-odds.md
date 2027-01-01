---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**Four new calculations in `@insiderfinance/totalfinance/risk`.**

- `implementationShortfall` measures what a finished order cost against the price when you decided,
  split into delay, trading, the part that never filled, and fees.
- `gammaThetaBreakeven` finds how far the underlying must move for gamma to pay for theta, from the
  Greeks of one option or a whole position, and the average P&L at the volatility you expect.
- `riskOfRuin` gives the exact probability of losing a set share of your account within a number of
  trades, or of reaching a profit target first.
- `marketMakingQuotes` returns Avellaneda–Stoikov bid and ask quotes that move with inventory.

The [trade costs and position odds guide](https://github.com/InsiderFinance/totalfinance/blob/main/docs/guides/trade-costs-and-position-odds.md)
shows each one.
