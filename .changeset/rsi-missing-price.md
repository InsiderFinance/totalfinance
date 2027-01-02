---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**`rsi` no longer hides a missing price.** With a `NaN` in the series, every later value used to be finite
and wrong. It is now `NaN` from the gap on, as `rma`, `ema`, `atr` and `adx` already were. Complete series
give exactly the same values as before.

The same fix applies to `stochRsi`, `connorsRsi`, `qqe`, `cmo` with `talib: true`, `plusDM`, `minusDM`, `dmi`,
`relativeVolatilityIndex`, `inertia`, `klinger` and `kvo`.

A series that starts with `NaN`, such as another indicator's warmup, now gives `NaN` throughout. Drop those
values before you call `rsi`.
