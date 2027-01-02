---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**`rsi` no longer hides a missing price.** With a `NaN` or `undefined` in the series, later values used to be
finite and wrong. They are now `NaN`, as in `rma`, `ema` and `atr`. A `null` counts as missing too. Complete
series give exactly the same values as before.

The same fix applies to `stochRsi`, `connorsRsi`, `qqe`, `cmo` with `talib: true`, `plusDM`, `minusDM`, `dmi`,
`relativeVolatilityIndex`, `inertia`, `ebsw`, `klinger` and `kvo`, and to an `adx` stream whose first bar has no
high or low.

A series that starts with `NaN`, such as another indicator's warmup, now gives `NaN` throughout. Drop those
values before you call `rsi`.

A stream that an earlier version saved after a gap still holds the wrong averages. Rebuild it from its prices.
