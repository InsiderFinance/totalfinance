# Calculate the TAAPI catalog on your own data

The December 1, 2026 [TAAPI directory](https://taapi.io/indicators/) lists 263 endpoint names. The SDK has 225 qualified indicator mappings and the 38 supplied-data routes below. The [indicator matrix](./ta-compatibility.md) lists each qualified name. These are calculation and discovery mappings. Matching a vendor's defaults, output fields or event timestamps requires checking the same input history. Outside the dated directory, `volumeprofile` maps to `volumeProfile` and `highVolumeNodes`, and `srl` to `supportResistanceEvidence`.

## First chart

```ts
import {
  fairValueGapHistory,
  sessionRangeHistory,
  candleVolumeSplit,
} from '@insiderfinance/totalfinance/technical-analysis';

const bars = [100, 104, 108, 105, 100].map((close, i) => ({
  timestampMs: Date.UTC(2026, 0, 1, 12 * i), // open time of each 12-hour candle
  open: close,
  high: close + 1,
  low: close - 1,
  close,
  volume: 20,
  takerBuyVolume: 12,
}));

const gaps = fairValueGapHistory({ bars, fillMode: 'wick' }).value;
const created = gaps[2]!.created; // bullish zone from 101 to 107
const filled = gaps[4]!.filled; // includes that bullish zone
const sessions = sessionRangeHistory({ bars, calendar: { type: 'utc', period: 'day' } }).value;
const previousDay = sessions[2]!.previous; // January 1: high 105, low 99
const split = candleVolumeSplit({ bars, method: 'taker' }).value;
const buyPercent = split[0]!.buyPercent; // 60
```

## Study conventions

- **Gaps.** Three-candle geometry comes from `fairValueGaps`. A wick touching the far edge fills the gap. Close mode requires a close strictly beyond it. The threshold is gap width as a percentage of the middle candle's absolute close. A positive threshold with a zero middle close cannot qualify. Each history point contains only information available on that bar.
- **Sessions.** UTC weeks roll on Monday. For New York equities, pass `calendar: { type: 'usEquities', venue: NYSE, period: 'week', hours: 'regular' }` with `NYSE` from `@insiderfinance/totalfinance/calendars`. Venue rules determine holidays and early closes, and New York wall time handles DST. Other exchange callers supply a nondecreasing period start and the phase for each bar, which supports holidays, early closes, daylight saving time and premarket on their own calendar. Regular hours build OHLC from regular bars. Extended hours include premarket from 04:00 and postmarket until four hours after the close: 20:00, or 17:00 after a 13:00 early close. Later bars are closed. Premarket is separately reported. A partial initial period never becomes a previous range. For `usEquities`, the first period counts as complete when the feed starts on the period's first business day at or before its eligible open: the venue open for regular hours, or 04:00 for extended hours. Other calendars need the first bar at the period start, or `firstPeriodFromOpen: true` when the caller knows coverage began at the open. Supply complete observed feeds for subsequent periods. Each `timestampMs` is the bar's start time in Unix milliseconds, and a series that looks like Unix seconds is refused.
- **Volume.** `taker` requires a taker-buy quantity on each candle. `classified` requires buy and sell quantities that account for the entire bar, within a relative 1e-9 of its volume so sums of many float prints pass. Errors name the offending bar. Existing `footprintBars` can aggregate side-classified prints. `closeLocation` estimates the buy fraction as (close − low)/(high − low), with an even split on a flat bar. Zero total volume yields 50/50 shares and zero delta percentage. Mean and sum windows report volume-weighted shares and return null during warmup. UTC calendar anchors (`'hour'` through `'year'`) restart cumulative delta at each boundary. Session anchors take the same calendars as session ranges, such as `anchor: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'extended' }` or caller-supplied exchange assignments. Bars outside the selected hours keep their own delta but have a null cumulative delta and do not move the sum. Initial partial anchors return null until the next boundary unless explicitly declared complete. The unanchored series starts at the first supplied bar.
- **Trendlines.** The default trailing window is 200 bars (maximum 512). Candidate rails join two strict same-side pivots and use all subsequent confirmed same-side pivots within the specified tolerance. A pivot or a close beyond the adverse tolerance after the first anchor discards the line, so a sell-off through support removes it before any new pivot forms. Tolerance can be absolute in price units or a multiple of each pivot's Wilder ATR. Results rank by touch count, most recent touch and then anchor order. Wick and closing prices are supported. Output is an as-of snapshot.
- **Horizontal lines.** Group the lower or upper candle body edges into bands spanning 2% of the respective observed price range, starting at its minimum. Select the longest chain of same-band touches spaced 10–100 bars apart, taking the earliest completion on ties. Support requires two touches, resistance three. The line price is the mean of the qualifying body edges.
- **Swings.** Fibonacci selects the largest chronological peak-to-trough or trough-to-peak move in the lookback, or the largest move in a requested direction. The selection is an as-of snapshot, so a later bar can extend its end or replace it. A single candle cannot supply both endpoints. Ties retain the earliest completion, then the up move. RSI divergence anchors on strict RSI pivots and compares candle lows or highs at those pivots. The next same-side pivot replaces its predecessor even if the pair is outside the inclusive spacing window. The confirmation bar follows the pivot by the configured right window. ZigZag records `confirmedAt` for every pivot: the bar whose high or low first completed the reversal. A bar cannot both set an extreme and confirm a reversal away from it, because its high and low have no known order. Act on a pivot at `confirmedAt`, never at its own timestamp.
- **Numerical studies.** `regressionStandardError` returns √(residual sum of squares/(n−2)) for an intercept and slope fitted against consecutive bar indices. `standardError` remains the sample standard error of the mean. `priceDeviationFromMean` returns signed price units and `bias` returns percentage deviation. The `round` study rounds ties toward positive infinity. `openingMarubozu` requires an observed open, a nonzero body and zero opening shadow. `beltHold` retains the adaptive long-body and short-shadow rules.
- **Price direction.** TAAPI describes `pd` as dispersion yet publishes −0.6. On the archived BTCUSDT candle, the last five close changes have four declines and one advance. The mean sign is −0.6. Our `priceDirectionBalance` implements this signed statistic, counting a flat change as zero. One same-input example cannot distinguish every possible formula. Use the canonical name for this candidate. Standard deviation and mean absolute deviation are available for unsigned dispersion. [Vendor sample](https://taapi.io/indicators/price-direction/)
- **Vendor parameters.** `taapi:dmi` resolves to our ADX study with ADX and both directional indicators. `taapi:dm` and `taapi:di` use the movement or indicator pair in the DMI result. `taapi:volatility` needs explicit annualization. Read each card for units, seed, warmup and parameters. The [first set of studies](./ta-patterns-and-studies.md) includes the verified ADR, DSS and Alligator comparisons.

## Report and projection routes

| Vendor endpoint              | SDK calculation             | How to use it                                                                   |
| ---------------------------- | --------------------------- | ------------------------------------------------------------------------------- |
| `advancedpatternsbearish`    | `chartPatterns`             | Select results with direction `bearish`.                                        |
| `advancedpatternsbullish`    | `chartPatterns`             | Select results with direction `bullish`.                                        |
| `candles`                    | `ohlcvFromBars`             | Project supplied bars to OHLCV.                                                 |
| `cupandhandle`               | `chartPatterns`             | Set `patterns: ['cupAndHandle']`.                                               |
| `cupandhandleinverse`        | `chartPatterns`             | Set `patterns: ['inverseCupAndHandle']`.                                        |
| `doublebottom`               | `chartPatterns`             | Set `patterns: ['doubleBottom']`.                                               |
| `doubletop`                  | `chartPatterns`             | Set `patterns: ['doubleTop']`.                                                  |
| `fibonacciretracement`       | `fibonacciSwingRetracement` | Select an automatic or directed swing and its price levels.                     |
| `fvg`                        | `fairValueGapHistory`       | Read created, filled, counts and latest open zones on each bar.                 |
| `headandshoulders`           | `chartPatterns`             | Set `patterns: ['headAndShoulders']`.                                           |
| `inverseheadandshoulders`    | `chartPatterns`             | Set `patterns: ['inverseHeadAndShoulders']`.                                    |
| `momentumsr`                 | `momentumLevelSegments`     | Use the RSI pivot method.                                                       |
| `pd`                         | `priceDirectionBalance`     | Candidate for the published signed example. See the price direction note above. |
| `pivotpoints`                | `pivots`                    | Select the pivot method and provide the prior candle.                           |
| `prevhl`                     | `sessionRangeHistory`       | Group by UTC day/week or assign exchange sessions.                              |
| `price`                      | `ohlcvFromBars`             | Read the latest supplied close.                                                 |
| `priorswinghigh`             | `priorSwingLevels`          | Read the most recent confirmed high and its candle close.                       |
| `priorswinglow`              | `priorSwingLevels`          | Read the most recent confirmed low and its candle close.                        |
| `resistanceline`             | `clusteredPriceLines`       | Read the qualifying upper-body price band.                                      |
| `resistancesegments`         | `momentumLevelSegments`     | Use thresholds and select resistance segments.                                  |
| `rsidivergence`              | `rsiPivotDivergences`       | Return all four event kinds.                                                    |
| `rsidivergencebearish`       | `rsiPivotDivergences`       | Set `kinds: ['bearish']`.                                                       |
| `rsidivergencebullish`       | `rsiPivotDivergences`       | Set `kinds: ['bullish']`.                                                       |
| `rsidivergencehiddenbearish` | `rsiPivotDivergences`       | Set `kinds: ['hiddenBearish']`.                                                 |
| `rsidivergencehiddenbullish` | `rsiPivotDivergences`       | Set `kinds: ['hiddenBullish']`.                                                 |
| `supportline`                | `clusteredPriceLines`       | Read the qualifying lower-body price band.                                      |
| `supportresistance`          | `supportResistanceEvidence` | Read confirmed swing clusters, role, proximity, touches and break history.      |
| `supportsegments`            | `momentumLevelSegments`     | Use thresholds and select support segments.                                     |
| `tdlines`                    | `pivots`                    | Use the DeMark method with the actual open.                                     |
| `trendlines`                 | `trendlineEvidence`         | Find confirmed lines with multiple touches.                                     |
| `triangleascending`          | `chartPatterns`             | Set `patterns: ['ascendingTriangle']`.                                          |
| `triangledescending`         | `chartPatterns`             | Set `patterns: ['descendingTriangle']`.                                         |
| `trianglesymmetricalbearish` | `chartPatterns`             | Set `patterns: ['bearishSymmetricalTriangle']`.                                 |
| `trianglesymmetricalbullish` | `chartPatterns`             | Set `patterns: ['bullishSymmetricalTriangle']`.                                 |
| `volume`                     | `ohlcvFromBars`             | Read the supplied volume for each candle.                                       |
| `volumedelta`                | `anchoredVolumeDelta`       | Choose a volume method and a cumulative reset anchor.                           |
| `volumesplit`                | `candleVolumeSplit`         | Choose reported taker volume, classified volume or an explicit estimate.        |
| `zigzag`                     | `zigzagStructure`           | Read timestamped swings, their confirmation bars and structure.                 |
