---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**`sharpe` no longer returns an enormous number for returns that do not vary.** Three returns of 0.0039 gave
about 1.17e17. They now give `null` with the existing warning. The check allows for the rounding in the returns
and their average, so a very steady series with a real spread keeps its ratio. All other values are the same.

The same fix applies to `rollingSharpe`, `informationRatio`, `sortino`, `autocorrelationAdjustedSharpe` and
`sharpeStatistics`, and so to the probabilistic and deflated Sharpe ratios.

`rollingSharpe` is `NaN` for a window that does not vary, as before when the deviation was exactly 0.
`rollingSharpe.explain()` still refuses a series with such a window, and now does so every time.
