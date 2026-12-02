# Named technical studies and chart evidence

Build the library calculations selected from the December 1 [gap review](../reviews/taapi-library-gaps-2026-12-01.md). Inputs come from the caller. Hosting, ticker lookup, subscriptions and market-data acquisition belong to the application.

## Decisions

1. Register seven indicators with batch, stream, snapshot, peek and explain under the usual technical-analysis imports. Treat each input as one chronological observation. Use existing SMA-seeded EMA and Wilder smoothing. A point exists only once every field exists, as for MACD: batch warmup rows hold NaN in every field, and streams and `peek` return null. Null inside a point marks a value that is mathematically undefined, such as ADR's percentage on a zero low or zero reference range. Document zero denominators per study.
2. Classic stochasticMomentumIndex uses the rolling high/low midpoint, two successive equal-length EMAs of distance and half-range and an EMA signal. doubleSmoothedStochastics uses the Bressert stochastic/EMA/stochastic/EMA sequence with an EMA trigger. intradayMomentumIndex requires a supplied open on every candle and rolls the positive/absolute candle bodies.
3. acceleratorOscillator subtracts an SMA from Awesome Oscillator. averageDailyRange uses one bar per supplied session and the preceding completed ranges, averages each preceding range as a percent of its low and current usage as a percent of that range. williamsAlligator uses Wilder averages of median price with causal plotting delays. mcClellanOscillator accepts daily net breadth of the caller's universe and uses fast minus slow EMA. A named count helper computes raw or ratio-adjusted net advances.
4. chartPatterns accepts strictly chronological timestamped bars, configurable swing strength, price tolerance and a selection of named patterns. Use strict, alternating swing geometry. Double tops/bottoms have two matching extremes. Head-and-shoulders needs two matching shoulders and a higher head in oriented coordinates. Cup-and-handle needs matching rims, a broad cup with an interior basin and a shallower, shorter handle. Triangles need converging upper/lower rails, one flat or both sloping. Symmetrical geometry can resolve in either direction. Distinguish pivot, geometry confirmation and closing breakout. Project one pattern height from the breakout rail. Bound the breakout search by pattern duration and the triangle apex. Disclose invalidation and expiration.
5. Support/resistance evidence preserves swing touches, origin, current role, signed percent distance, first closing break and nearest levels. Cluster swings in the order they are confirmed, so a later swing never regroups a level already reported and every level is reproducible from the bars up to its confirmation. The legacy `supportResistance` keeps its price-sorted clusters. Momentum segments use Wilder RSI and rolling CMO thresholds, or confirmed RSI pivots at the corresponding price with a minimum duration. Report half-open intervals and timestamps. Volume nodes group positive local-maximum plateaus in ordered bar- or trade-profile bins. Disclose method, window and threshold.
6. Qualified TAAPI names support discovery without changing existing bare names. The catalog lives in code and accounts for every dated vendor name as an indicator, a chart report or a withheld name. A qualified indicator name binds the vendor's defaults and units, an explicitly undefined parameter keeps the binding, and discovery returns the bound name so a calculation reproduces it. Document vendor parameter and output translations and the limits of publicly described conventions. Exact vendor event identity requires same-input vendor outputs.

## Implementation and verification order

- Numerical studies and named discovery, with independent vectors, seed and streaming checks.
- Pattern and level reports, with positive, negative, reflected and chronological-prefix evidence.
- Publishable SDK import smoke, first-touch fixtures, generated contract and discovery references, focused tests and bundle budgets.

## Local acceptance evidence

- [x] The [study fixtures](../../packages/technical-analysis/test/named-studies.test.ts) check numerical vectors, restored streams and seven published vendor fields on archived candles.
- [x] The [chart fixtures](../../packages/technical-analysis/test/chart-evidence.test.ts) exercise each named geometry, its observation time, breakout and target, plus level and node evidence.
- [x] The [discovery workflow](../../packages/workflows/test/dogfood-recovery-discovery.test.ts) finds classic SMI by qualified alias, describes its warmup and calculates it using the canonical name.
- [x] Both code examples in the [developer guide](../guides/ta-patterns-and-studies.md) executed against the installed SDK tarball. Its first example confirms the double top at index 4 and breaks its neckline at index 5 with a target of 6.

The vendor comparison is bounded to the recorded fields and timestamp. Short-history seeding, flat-window behavior and vendor chart-event identity remain unverified.
