---
'@insiderfinance/totalfinance': minor
---

Add seven streaming technical studies, including classic Stochastic Momentum Index and McClellan breadth. Detect ten named chart patterns with timestamped confirmation and measured targets, inspect support/resistance and momentum intervals, and extract high-volume nodes from bars or trades. Qualified TAAPI study names preserve the existing bare SMI Ergodic alias.

Add fair-value gap tracking, session range history, candle volume splits and anchored delta, multi-touch trendlines, automatic Fibonacci and RSI-pivot divergence reports, plus registered mathematical transforms and regression residual error.

Find every TAAPI endpoint name in code. `VENDOR_ENDPOINTS` and `resolveVendorEndpoint` account for all 263 names in the December 1, 2026 directory: 224 registered indicators, 37 chart reports and 2 withheld names (`pd`, `vidya`). A qualified name computes the vendor's quantity: `resolveIndicator('taapi:…')` binds TAAPI's defaults and units, and `describeIndicator` shows the binding. `searchIndicators` returns matching report functions and matches qualified names exactly rather than fuzzily.

Behaviour changes for existing callers:

- `zigzag` pivots record `confirmedIndex`, the bar that completed the reversal. A bar can no longer set an extreme and confirm a reversal from it, and equal extremes keep the earliest bar.
- `linearDecay` and `exponentialDecay` decay from their own previous value, as their definitions require; the earlier lines collapsed to the input.
- TA-Lib `MININDEX`, `MAXINDEX` and `MINMAXINDEX` resolve with TA-Lib's conventions: positions in the series and a 30-bar window. The canonical rolling extreme-index studies keep their bars-ago default and gain `indexBasis`; `mama` gains `source`.
- `bollingerBandWidth` gains `unit`, `forecastOscillator` gains `forecastOrigin`, `apo` and `ppo` gain `movingAverageType`, and `volumeOscillator` gains `average`. Their defaults are unchanged.
- `openingMarubozu` is a candlestick pattern with the adaptive long-body rule.
- SMI, double-smoothed stochastics and Williams Alligator emit a point only once every field exists, like MACD, so their warmups grow by the signal or slowest line. SMI and its signal are bounded to ±100.
- `pivots` accepts timestamped bars, adds a `traditional` method with R1–R5 and S1–S5, and requires an open for the DeMark method instead of using the close.
- `anchoredVolumeDelta` can reset on exchange sessions. US extended hours end four hours after the close, so 17:00 on early-close days. A US equities feed that starts at or before the first eligible open counts its first period as complete.
- Chart reports refuse a series whose first timestamp looks like Unix seconds, and classified volume accepts float sums within a relative 1e-9.
- Candlestick patterns read as no pattern when any bar in their window, including the averaging bars, has no open, instead of counting it as a zero body.
- `zigzag` measures a reversal against the extreme's absolute price and requires price to move, so flat, zero or negative prices no longer confirm pivots.
- Position-based extreme indexes (`indexBasis: 'position'`, TA-Lib and TAAPI names) follow TA-Lib's tie rule.
- `volumeProfile` allocates bar volume in offsets from the window low, so narrow ranges at high prices split evenly.
- `searchIndicators` returns a bound external name (`taapi:bbw`) with its bound defaults, and an explicitly undefined parameter keeps the binding. The workflow `technical_analysis.calculate` accepts those names and echoes the requested name.
