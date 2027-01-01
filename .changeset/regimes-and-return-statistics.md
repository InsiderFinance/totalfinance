---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**Market regimes, tomorrow's GARCH volatility and a Sharpe ratio for returns that carry over.**

- `fitMarketRegimes` finds calm and volatile regimes in a return series, with how volatile each is, how
  long it lasts and how often it occurs. `marketRegimeProbabilities` says how likely each regime is on each
  day, with and without later returns.
- `garchConditionalVariance` runs a `fitGarch` model over returns and gives the variance it expects next,
  which `garchForecast` needs and nothing computed before.
- `autocorrelationAdjustedSharpe` corrects the Sharpe ratio for returns that depend on earlier ones, as
  Lo (2002) describes, with a t-statistic and p-value that allow for the same effect.

The [regimes and return statistics guide](https://github.com/InsiderFinance/totalfinance/blob/main/docs/guides/regimes-and-return-statistics.md)
shows each one.
