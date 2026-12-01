# TotalFinance technical-analysis gaps compared with TAAPI

Date: December 1, 2026. Library source: `e5a5b6fc288be4a7a1741231aa986ce0a9a7f69c`.
Status: historical capability investigation at the commit above. The [chart studies guide](../guides/ta-patterns-and-studies.md) records the subsequent additions and same-input comparisons. The [catalog guide](../guides/ta-supplied-data.md) maps all 263 names to the SDK.

TotalFinance already supplies most ordinary technical-analysis calculations. Its largest missing
calculation family is **named chart-pattern detection**. Smaller gaps include classic Stochastic
Momentum Index, Double Smoothed Stochastics, Intraday Momentum Index, and some packaged studies and
price-level methods. A ticker-to-technicals service also needs data acquisition and hosting, which
belong outside the pure calculation package.

This is the library-side companion to
[InsiderFinance issue #1313](https://github.com/InsiderFinance/insiderfinance-app/issues/1313), which
records the hosted API, TAAPI's broader offering and market-data requirements. It does not change
the active queue in [implementation-order.md](../implementation-order.md).

## What already exists

The live registry reports **335 indicators**. The generated
[TA-Lib matrix](../compatibility/talib-coverage.md) records implementations of all **158 TA-Lib
functions**, including the standard candlestick family. These counts describe different inventories
from TAAPI's advertised 250+ endpoints; they do not establish a coverage percentage or numerical
equivalence.

| Capability                       | Existing TotalFinance surface                                                                                                                                                                                                                           |
| -------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard and specialized studies | RSI, MACD, Stochastic, ADX, CCI, Ichimoku, Supertrend, KAMA, Fisher Transform, Donchian Channels, MFI, and the other entries in the [indicator registry](../guides/ta-indicators.md).                                                                   |
| Divergence                       | [divergence and divergences](../../packages/technical-analysis/src/divergence.ts): regular and hidden bullish/bearish events using confirmed price pivots.                                                                                              |
| Candlesticks                     | [candlesticks](../../packages/technical-analysis/src/candlesticks.ts), including the standard TA-Lib detectors.                                                                                                                                         |
| Structure                        | [pivots, swings, supportResistance, trendlines, session ranges and previousSessionLevels](../../packages/technical-analysis/src/price-action.ts); [fairValueGaps and other structure tools](../../packages/technical-analysis/src/price-action-ext.ts). |
| Volume and order flow            | [Bar-based volume profile](../../packages/technical-analysis/src/volume-core.ts); [trade-level CVD, tickVolumeProfile and footprintBars](../../packages/technical-analysis/src/microstructure.ts).                                                      |
| Calculation delivery             | [Registry-driven calculation, list and describe operations](../../packages/workflows/src/operations-compute.ts), available through the existing local HTTP/CLI/MCP infrastructure. These accept supplied numbers or bars.                               |
| Incremental computation          | Stateful indicators, snapshots and restore, described in the [streaming guide](../guides/ta-live-charts.md). This is already implemented computation, independent of a WebSocket feed.                                                                  |
| Optional provider connection     | The [current connector journey](../guides/community-connector-first-success.md) can obtain bars from an independently installed provider and pass them to ordinary indicators. Provider availability and source rights remain external.                 |

## Missing calculations and named studies

“Missing” below means no corresponding named implementation was found in the inspected public
exports, live registry and relevant source. Some studies can be composed from existing primitives;
that is a smaller gap than a new detector engine.

| Gap                               | What is absent                                                                                                                                                                                                                                                                                                                    | Inputs and existing foundation                                                                                                                                                                 |
| --------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Named multi-swing chart patterns  | Cup-and-handle and inverse, head-and-shoulders and inverse, double top/bottom, ascending/descending and bullish/bearish symmetrical triangles; composite pattern queries. A useful detector needs geometry, state, confirmation/breakout times and projections. [TAAPI example](https://taapi.io/indicators/cupandhandle/).       | Chronological OHLC history, with timestamps supplied alongside the calculation. Existing swings, channels and breakouts are building blocks. No additional market feed is inherently required. |
| Classic Stochastic Momentum Index | The range-midpoint, double-smoothed SMI and its signal line. [TAAPI SMI](https://taapi.io/indicators/smi/).                                                                                                                                                                                                                       | High, low and close history. Existing extrema and smoothing primitives help, but SMI Ergodic is a different formula.                                                                           |
| Double Smoothed Stochastics       | A named DSS calculation and trigger line. [TAAPI DSS](https://taapi.io/indicators/dss/).                                                                                                                                                                                                                                          | OHLC history and stochastic/EMA stages. This is not interchangeable with ordinary Stochastic, Stochastic RSI or Schaff Trend Cycle.                                                            |
| Intraday Momentum Index           | A named IMI calculation based on changes from each candle's open to its close. [TAAPI IMI](https://taapi.io/indicators/imi/).                                                                                                                                                                                                     | Opens and closes, with rolling gain/loss sums. Ordinary RSI uses changes between closes and is not a substitute.                                                                               |
| Momentum-derived level segments   | Dedicated RSI/CMO-based support/resistance segments, their active intervals and the associated momentum-pivot level method. [Support segments](https://taapi.io/indicators/supportsegments/), [resistance segments](https://taapi.io/indicators/resistancesegments/), [momentum levels](https://taapi.io/indicators/momentumsr/). | High/low/close history; existing RSI and CMO. Generic swing clustering does not implement these event rules.                                                                                   |

### Smaller compositions without named helpers

| Study                                                                         | Remaining work and inputs                                                                                                                                                                                                                                                                                               |
| ----------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| [Accelerator Oscillator](https://taapi.io/indicators/accelerator-oscillator/) | Package Awesome Oscillator minus its short SMA with an explicit warmup/parameter contract. Existing Awesome Oscillator, SMA and arithmetic supply the mathematics. OHLC input is sufficient.                                                                                                                            |
| [Average Daily Range](https://taapi.io/indicators/adr/)                       | Package the average high-low range of preceding completed bars, ADR percentage and current range usage. Existing candle-range, averages and lag operations help. Declare the daily/session basis and exclude the forming candle from the reference window. ATR includes previous-close gaps and is a different measure. |
| [Williams Alligator](https://taapi.io/indicators/williams-alligator/)         | Package three smoothed median-price averages with explicit periods and plotting displacements. Existing median-price, RMA and shift primitives help. A forward chart displacement must not become future-data access.                                                                                                   |
| [McClellan breadth](https://taapi.io/indicators/mcclellan-oscillator/)        | Package advances/declines aggregation and the fast/slow EMA difference. Existing EMA/APO mathematics helps. Inputs must be a supplied breadth series or aligned constituent prices and membership; QQQ's own candles do not contain this information. Seed and universe conventions need an explicit contract.          |

These helpers would improve completeness and discoverability. None is a prerequisite for returning
a useful initial snapshot with existing indicators.

## Partial coverage and compatibility work

### SMI is a real name collision

[aliases.ts](../../packages/technical-analysis/src/aliases.ts) maps the pandas-ta name `smi` to
`smiErgodic`. The [implementation](../../packages/technical-analysis/src/momentum-ext.ts) derives it
from the True Strength Index. TAAPI's `smi` instead measures close relative to the high/low range
midpoint. A successful alias lookup therefore does not prove the algorithms match.

Preserve the documented existing alias when designing any new classic SMI surface. Use a
descriptive canonical name and an explicit vendor mapping rather than silently changing consumers'
calculations. This investigation identifies the distinction; it does not classify the current
pandas-ta alias as a defect.

### Existing levels need richer result contracts

The current support/resistance report contains clustered prices and touch counts. TAAPI additionally
returns last-touch times, current-price roles, distance percentages and crossed-level flags in its
[support/resistance response](https://taapi.io/indicators/supportresistance/).

Those fields require additional calculations or retained swing provenance, plus a definition of
what counts as a touch or break. The existing function discards touch indices when clustering.
Nearest levels and distances are smaller derived outputs; historical break/last-touch evidence
requires the history. Keep these general calculations out of transport wrappers.

The existing volume-profile reports already contain bins, point of control and value area. TAAPI's
[profile](https://taapi.io/indicators/volumeprofile/) also identifies separate high-volume nodes and
window metadata. A named node/peak extractor is additional work; volume profile itself is present.
Use bar allocation or actual priced trades deliberately and disclose the method.

### Divergence exists, but vendor event identity is unverified

TotalFinance confirms price swings and compares indicator values at those swings. The
[TAAPI RSI-divergence documentation](https://taapi.io/indicators/rsidivergence/) describes RSI pivots
with its own left/right and range constraints. Both cover the four common divergence classes, but
their event sets can differ. Exact TAAPI compatibility would need its pivot/spacing recipe and
timestamp mapping, not a claim that TotalFinance lacks divergence detection.

### Names and simple projections are not whole missing algorithms

| TAAPI name or output                                         | Existing capability or remaining distinction                                                                                                                                                                                                                                                                                                                                                                         |
| ------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Donchian, Keltner, Fisher, Coppock and Wilder/SMMA spellings | Existing Donchian, Keltner, Fisher Transform, Coppock and RMA implementations; map names and verify conventions.                                                                                                                                                                                                                                                                                                     |
| TD Lines                                                     | The documented DeMark projected high/low formula is already present in `pivots` with the `demark` method. Supply an explicit open and correct reference candle; this is not a missing DeMark calculation. [Vendor formula](https://taapi.io/indicators/tdlines/).                                                                                                                                                    |
| Prior swing highs/lows and previous day/week levels          | Existing swing and prior-session helpers. A service must supply session grouping, periods and timestamps; richer live range/breakout fields may need composition.                                                                                                                                                                                                                                                    |
| Opening Marubozu                                             | No exact vendor alias was found. Existing `beltHold` already detects a long body with a very short shadow at its opening end. Compare threshold conventions before calling this a missing pattern or adding a duplicate. [Vendor description](https://taapi.io/indicators/openingmarubozu/).                                                                                                                         |
| abs, round, trunc, degrees/radians                           | No corresponding named vector TA indicators were found. JavaScript/core scalar operations can supply simple mappings; registration, metadata and streaming would be packaging work if desired.                                                                                                                                                                                                                       |
| Volume delta and volume split                                | Existing trade-sign/CVD/footprint tools and a bar-based CVD proxy. A single bar/taker-volume result with buy/sell amounts, percentage, reset anchor and method is not the same public contract. Additional aggregation/mapping may be useful; the source's actual taker-volume feed remains external. [Vendor delta](https://taapi.io/indicators/volume-delta/), [split](https://taapi.io/indicators/volume-split/). |
| General vendor result compatibility                          | Field names, percentage units, smoothing seeds, flat-window handling, confirmation delay, reset anchors and source windows need per-study checks. Existing TA-Lib certification does not certify every TAAPI convention.                                                                                                                                                                                             |

## Service capabilities that belong outside the calculation library

TAAPI also sources and serves live prices/candles, maintains stock and crypto symbol coverage,
loads history, manages subscriptions and pushes computed values to clients. These are real service
differences. They are not missing financial formulas.

TotalFinance already has provider-neutral research connections, supplied-data operation dispatch
and incremental calculation. It does not include a hosted market-data entitlement, managed candle
archive, automatically subscribed feed or managed indicator WebSocket service. A configured provider
can fetch bars through the existing connection contract; there is no built-in ticker-only,
multi-indicator snapshot and rating profile that bundles that process into a hosted product.

For the requested ticker-in result, the service needs instrument identity, sufficient ordered OHLCV,
source/session/adjustment metadata and a documented profile. Trade-level delta needs classified
trades or supplied taker volumes; constituent breadth needs the constituent inputs. Missing actual
volume is a data qualification issue, not a reason to remove existing volume indicators.

The app/API owns these integration requirements in issue #1313. Network access, provider credentials,
commercial data subscriptions and deployment must remain outside pure technical-analysis functions.

## Suggested priorities

These are Agent proposals, not scheduled implementation work:

1. Deliver a useful hosted snapshot from existing calculations through the app/API task. No catalog
   expansion is required for that first result.
2. If expanding TotalFinance, prioritize the named chart-pattern family and richer level evidence.
   They add outputs that the current primitives do not yet package as complete detections.
3. Add classic SMI, DSS and IMI as explicit studies, then the smaller Alligator, Accelerator and ADR
   compositions when selected. Keep the existing SMI Ergodic behavior intact.
4. Add a breadth helper only with explicit supplied-series/universe contracts. Treat vendor aliases
   and scalar convenience transforms as compatibility work, not headline capabilities.

Any selected implementation needs its own controlling specification, causal detection rules,
boundary validation, batch/stream and snapshot contracts where applicable, public discovery/output
metadata, and independent numerical or geometry evidence. In particular, chart-pattern history must
distinguish the pivot time from the later time when the pattern became knowable.

## Investigation evidence and limits

- Read the official [TAAPI directory](https://taapi.io/indicators/) and inspected candidate study
  pages. The rendered directory contained 263 entries; its linked documentation also exposed a
  volume-profile page outside that rendered list. Counts are a dated inventory, not a completeness
  guarantee.
- Ran a source-based name-resolution audit on Node 22.23.2, using pnpm 10.32.0 and the frozen
  lockfile: 186 directory endpoint names resolved through the existing alias registry and 77 did
  not. Manually inspected unresolved families and relevant named exports. Many unresolved names are
  existing batch helpers, different spellings, trivial projections or external data endpoints.
  Conversely, SMI resolved by name while identifying a different study.
- Inspected registry exports, aliases, candlesticks, divergence, price action, momentum/volume
  implementations, local operations and the current connector journey. Confirmed the live registry
  count is 335. The TA-Lib coverage statement above is existing repository evidence, not a new
  numerical certification in this task.
- This is a capability and contract comparison, not a 263-endpoint numerical parity suite. No
  authenticated TAAPI calls or private market-data reads were performed. Some vendor pages retain
  older API wording; names/defaults alone do not certify current endpoint behavior.
- TAAPI's `pd` directory description and linked price-direction page were inconsistent/unavailable
  during inspection. It remains a vendor-contract question; no exact-parity or confirmed-missing
  claim is made for that helper.

The comparison does not imply that every other TAAPI endpoint is interchangeable. Exact vendor
compatibility remains unverified wherever a dated, same-input comparison has not established it.
