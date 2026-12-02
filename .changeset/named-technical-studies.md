---
'@insiderfinance/totalfinance': patch
---

Add seven streaming technical studies, including classic Stochastic Momentum Index and McClellan breadth. A composite study emits a point only once every field exists, like MACD, and SMI and its signal are bounded to ±100. Detect ten named chart patterns with timestamped confirmation and measured targets, inspect support/resistance and momentum intervals, and extract high-volume nodes from bars or trades. Add `openingMarubozu` to the candlestick catalog with the adaptive long-body rule. Qualified TAAPI study names preserve the existing bare SMI Ergodic alias.

Add fair-value gap tracking, session range history, candle volume splits and anchored delta, multi-touch trendlines, ZigZag structure, automatic Fibonacci and RSI-pivot divergence reports, plus registered mathematical transforms and regression residual error. Session ranges and anchored delta accept UTC periods, US equities venues (holidays, early closes and DST, with extended hours ending four hours after the close) and supplied exchange sessions. Declaring `barIntervalMs: 86_400_000` reads US equities daily bars as whole sessions on the New York date of their midpoint; placement never depends on later bars, and bars that straddle the open or the selected session's cutoff are flagged. Chart reports warn when every timestamp looks like Unix seconds, and classified volume accepts float sums within a relative 1e-9.

Find every TAAPI endpoint name in code. `VENDOR_ENDPOINTS` and `resolveVendorEndpoint` account for all 263 names in the December 1, 2026 directory: 224 registered indicators, 37 chart reports and 2 withheld names (`pd`, `vidya`). A qualified name computes the vendor's quantity: `resolveIndicator('taapi:…')` binds TAAPI's defaults and units, and `describeIndicator` shows the binding and its evidence.

Behaviour changes for existing callers:

- `zigzag` pivots record `confirmedIndex`, the bar that completed the reversal. A bar can no longer set an extreme and confirm a reversal from it, equal extremes keep the earliest bar, and a reversal is measured against the extreme's absolute price and needs price to move, so flat, zero or negative prices no longer confirm pivots.
- `linearDecay` and `exponentialDecay` decay from their own previous value, as their definitions require; the earlier lines collapsed to the input.
- TA-Lib `MININDEX`, `MAXINDEX` and `MINMAXINDEX` resolve with TA-Lib's conventions: positions in the series, a 30-bar window and TA-Lib 0.8.3's tie rule, where equal extremes name the newest bar. The canonical rolling extreme-index studies keep their bars-ago default and gain `indexBasis`.
- `bollingerBandWidth` gains `unit`, `forecastOscillator` gains `forecastOrigin`, `apo` and `ppo` gain `movingAverageType`, `volumeOscillator` gains `average` and `mama` gains `source`. Their defaults are unchanged. The matching stream classes take the new option inside their existing parameters object, and `MinMaxIndexStream` also accepts `{ period, indexBasis }` beside a bare period.
- `pivots` accepts any SDK candle shape, including timestamped bars with taker or classified volume, validates each declared field, adds a `traditional` method with R1–R5 and S1–S5, and requires an open for the DeMark method instead of using the close.
- Candlestick patterns report no signal when they read an open that a bar did not supply, including the bars behind a body or shadow average, instead of counting it as a zero body. Patterns whose rules use only ranges are unaffected.
- `volumeProfile` allocates bar volume in offsets from the window low, so narrow ranges at high prices split evenly.
- `searchIndicators` returns matching chart-report functions beside indicators, finds them by plain words, matches qualified names exactly rather than fuzzily, and returns a bound external name (`taapi:bbw`) with its bound defaults. An explicitly undefined parameter keeps a binding. The workflow `technical_analysis.calculate` accepts bound names and echoes the requested name.
- Parameter errors from studies that need a parameter to build (such as `sma`) name the study instead of a generic "indicator".
