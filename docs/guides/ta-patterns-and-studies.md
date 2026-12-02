# Detect a chart pattern and read the evidence

Use the technical-analysis subpath with your own closed candles in chronological order. Each `timestampMs` is the bar's start time in integer Unix milliseconds. A series whose every timestamp looks like Unix seconds still computes, with a warning in its diagnostics. This six-bar example produces a double top.

```ts
import { chartPatterns } from '@insiderfinance/totalfinance/technical-analysis';

const bars = [8, 12, 9, 12, 10, 8].map((close, i) => ({
  timestampMs: 1_700_000_000_000 + i * 60_000,
  open: close,
  high: close,
  low: close,
  close,
}));

const { patterns } = chartPatterns({ bars, patterns: ['doubleTop'], strength: 1 });
const top = patterns[0]!;
top.pivots.map((p) => p.index); // [1, 2, 3]
top.confirmedAt.index; // 4: the second high now has a right-hand bar
top.breakout?.index; // 5: close 8 crosses below the neckline at 9
top.breakout?.target; // 6: neckline 9 minus height 3
```

Omit the filter to query all ten names. Each result has the constituent pivots, breakout and invalidation rails, height, projected target and state. The default swing strength is two bars on either side. The default matching tolerance is 0.01 of the larger absolute price. The measured target describes the geometry in price units. It carries no probability of being reached.

| Names                                                      | Geometry                                                                                                                                                                                                                                            |
| ---------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `doubleTop`, `doubleBottom`                                | Two matching extremes around one intervening swing. The intervening price is the breakout level.                                                                                                                                                    |
| `headAndShoulders`, `inverseHeadAndShoulders`              | Two matching shoulders, a more extreme head, and a neckline through the intervening swings.                                                                                                                                                         |
| `cupAndHandle`, `inverseCupAndHandle`                      | Matching rims separated from the basin by at least two bars on each side. At least one third of the cup's width, with a minimum of two bars, visits the deepest third. The handle lasts less time than the cup and retraces at most half its depth. |
| `ascendingTriangle`, `descendingTriangle`                  | Two swing highs and two swing lows define converging rails. The breakout rail is flat within tolerance and the opposite rail slopes toward it.                                                                                                      |
| `bullishSymmetricalTriangle`, `bearishSymmetricalTriangle` | Both rails slope inward. The two directional candidates share the geometry. A decisive close resolves their respective states.                                                                                                                      |

A strict swing needs both neighbors and excludes equal extremes. Outside bars can lack a knowable intrabar order, so a bar qualifying as both high and low starts a fresh sequence. A setup first becomes observable at `confirmedAt`. From that bar, the first close beyond either rail resolves it. An unresolved setup expires after one formation width of additional bars, or when triangle rails meet. Use `resolvedAt` or `breakout` to time events in a backtest. A later swing can define another setup with its own confirmation.

## Choose a level report

- `supportResistanceEvidence({ bars })` clusters confirmed highs and lows in the order they are confirmed. Each swing joins the nearest level within tolerance or starts a new one, and later swings never regroup earlier ones. A level's price is the mean of its members and becomes knowable at `confirmedAt`, when its last member is confirmed. A level reported with `confirmedAt` at or before a bar has the same price, members and confirmation in a report computed only from bars up to that bar. Each level retains the timestamps of its member swings, most recent touch, origin, current role and first break. A later bar touches when its high–low interval overlaps the cluster's tolerance band. A break requires a close outside the band on the adverse side at or after `confirmedAt`. The signed distance is 100 × (level − latest close) / |latest close|. A zero close gives a null distance. Nearest levels are strictly above or below the close.
- `momentumLevelSegments({ bars, method: 'thresholds' })` starts support at a candle low when Wilder RSI is below 25 and rolling CMO exceeds 50. Resistance uses RSI above 75 and CMO below −50. RSI defaults to nine bars and CMO to three. Each qualifying bar replaces the prior segment on its side. The alternative `method: 'rsiPivots'` anchors a level to the low/high at a strict RSI swing and delays visibility until the swing is confirmed and its minimum active length is observed. In both modes, start is inclusive and end is exclusive. A null end denotes an active segment.
- `highVolumeNodes({ source: 'bars', bars, bins: 24 })` allocates actual supplied volume by bar-range overlap. Pass `{ source: 'trades', trades }` with timestamped price/size prints for traded-price allocation. Each contiguous positive peak plateau produces one price interval and its combined volume. Bins within a relative 1e-9 of the largest bin count as equal, so floating-point allocation noise cannot split a flat plateau into a false peak. Edge peaks qualify. The default peak floor is half the largest bin. Each report includes the method, observation count and window timestamps.

## Calculate and stream the named studies

```ts
import {
  mcClellanOscillator,
  netAdvances,
  stochasticMomentumIndex,
} from '@insiderfinance/totalfinance/technical-analysis/momentum';

const smi = stochasticMomentumIndex.stream({ period: 3, smooth: 2, signal: 2 });
for (const close of [10, 12, 11, 15, 13, 14]) {
  smi.next({ high: close + 1, low: close - 1, close });
}
const resumed = stochasticMomentumIndex.fromJSON(JSON.parse(JSON.stringify(smi.toJSON())));
const provisional = resumed.peek({ high: 12, low: 9, close: 10 });

const counts = [
  { advances: 6, declines: 3 },
  { advances: 5, declines: 4 },
  { advances: 3, declines: 6 },
];
const oscillator = mcClellanOscillator(
  counts.map((row) => netAdvances(row)),
  { fast: 2, slow: 3 },
);
```

All seven studies support aligned batch values, `.explain()`, `.stream()`, `.peek()` on the stream, and snapshot restore. A point exists only once every field exists. Batch warmup rows hold NaN in every field, and streams and `peek` return null. Null inside an ADR point means that percentage is undefined, because the low or the reference range is zero. SMI and its signal are bounded to −100 through 100. Call `.explain()` for the warmup, resolved parameters and conventions. For Alligator, individual lines appear at their plotted positions, and the first point waits for the slowest delayed line. Applying another shift would double the displacement.

| Qualified discovery name  | TotalFinance calculation    | Vendor parameter → SDK parameter                                              | Outputs and conventions                                                                                                                                                                                                                                                                    |
| ------------------------- | --------------------------- | ----------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `taapi:smi`               | `stochasticMomentumIndex`   | percentageKLength → period, percentageDLength → smooth, emaLength → signal    | Range-midpoint oscillator and EMA signal in −100 to 100. Both smoothing stages use the same period. Flat range gives zero. Bare `smi` resolves to `smiErgodic`. [SMI](https://taapi.io/indicators/smi/)                                                                                    |
| `taapi:dss`               | `doubleSmoothedStochastics` | pds → period, emaLength → smooth, triggerLength → trigger                     | Bressert stochastic/EMA twice, returning `dss` and EMA `trigger`. Flat stochastic windows use 50. [DSS](https://taapi.io/indicators/dss/)                                                                                                                                                  |
| `taapi:imi`               | `intradayMomentumIndex`     | period → period                                                               | Positive candle bodies as a percentage of total absolute bodies. Supply an open on every row. Flat windows return 50. [IMI](https://taapi.io/indicators/imi/)                                                                                                                              |
| `taapi:accosc`            | `acceleratorOscillator`     | lengthFast → fast, lengthSlow → slow                                          | Awesome Oscillator minus its trailing five-bar SMA. The SDK exposes the latter as `signal`. [Accelerator](https://taapi.io/indicators/accelerator-oscillator/)                                                                                                                             |
| `taapi:adr`               | `averageDailyRange`         | period → period                                                               | One bar per session. Returns previous-window `averageRange` and `averageRangePercent`, plus `currentRange` and `rangeUsedPercent`. A zero low or zero reference range yields null for the affected percentage. [ADR](https://taapi.io/indicators/adr/)                                     |
| `taapi:williamsalligator` | `williamsAlligator`         | jaws/teeth/lips Length → jaw/teeth/lips Period, corresponding Offset → Offset | Jaw, teeth and lips are SMA-seeded Wilder averages of median price, delayed by the nonnegative plotting offsets. [Alligator](https://taapi.io/indicators/williams-alligator/)                                                                                                              |
| `taapi:mcclellan`         | `mcClellanOscillator`       | fastPeriod → fast, slowPeriod → slow                                          | SMA-seeded EMA difference on one net breadth observation per session of the caller's universe. Use `netAdvances({advances, declines, ratioAdjusted: true})` for the 1000-scaled ratio. Zero participation contributes zero. [McClellan](https://taapi.io/indicators/mcclellan-oscillator/) |

Pass a qualified name to `resolveIndicator(name)` to get its registry entry and callable. The package also maps qualified spellings for Donchian, Keltner, Fisher, Coppock and Wilder smoothing. Parameter objects use the SDK names.

### What the numerical comparison covers

The [offline fixture](../../packages/technical-analysis/test/golden/binance-btcusdt-2026-11-09.json) records 360 consecutive Binance BTCUSDT hourly candles. The last candle opened at 10:00 UTC on November 9, 2026. The calculation tests reproduce TAAPI's published prior-window ADR and ADR%, jaw/teeth/lips, DSS and DSS trigger at that timestamp. The hourly ADR comparison exercises the window arithmetic. Classic daily use takes daily bars. The vendor's ADR example uses a forming range of 228.04 while the closed candle ranges over 295.56. Fields consuming that live candle can differ. The tests also check the documented McClellan net count, 21 − 80 = −59. [Vendor candle](https://taapi.io/indicators/candles/) · [Numerical tests](../../packages/technical-analysis/test/named-studies.test.ts)

These comparisons cover the listed fields at one timestamp. Seeds on short histories, vendor flat-window behavior and chart-pattern or momentum-event identity are unverified. The library's independent fixtures exercise those local conventions and record the detection bar on each chart. [Chart evidence tests](../../packages/technical-analysis/test/chart-evidence.test.ts)

See the [remaining catalog calculations and mapping table](./ta-supplied-data.md) for session ranges, volume, gap tracking and additional chart rules.
