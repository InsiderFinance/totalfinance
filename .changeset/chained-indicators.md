---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**You can pass one indicator straight into another.** `ema(rsi(closes))` used to be `NaN` for every bar, because
RSI starts with `NaN` while it warms up. An indicator now starts at the first number it gets, and its output
stays aligned. The result is the same as on the trimmed series, for every indicator that takes a number series,
in batch and in streams. Bars with no high, low or close before the first price are skipped too.

`rsi(ema(closes))` and similar calls returned wrong numbers. In one test they were 12 points off at the start, and
closer later. They now give the exact value.

**A missing price no longer freezes a trend or a stop.** After a gap, `supertrend` could repeat one value for the
rest of the series. Its line and direction are now `NaN` from the gap on. So are the trend, flags or stop of
`psar`, `psarExt`, `pMax`, `atrTrailingStop`, `volatilityStop`, `swingTrailingStop`, `elderThermometer`, `amat`,
`htTrendMode` and `crossSignals`, and the flags of `archerObv` after a missing volume. `trendSignals`, `longRun`
and `shortRun` are `NaN` only while they compare with the missing value.

**`beta`, `alpha` and `treynor` return `null` for a benchmark that does not vary.** Rounding could leave a tiny
spread in equal returns, and dividing by it gave an enormous or random number. `treynor` is also `null` for a
fund that does not vary, because its beta is 0.

Results for complete data are exactly the same as before. A stream that an earlier version saved after a gap
still holds the wrong state. Rebuild it from its prices.
