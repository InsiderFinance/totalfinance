# @insiderfinance/totalfinance

## 0.1.11

### Patch Changes

- 5d913f3: **American options with dated dividends are priced correctly.** When `market.dividends` had an ex-date
  before expiry, every American engine tested early exercise against the stock price with the dividend
  already taken out. Calls came out too low, because exercising just before the ex-date was never worth
  it, and deep in-the-money puts too high, by up to the dividend. The value now lies within half a cent
  of an independent reference on a $40 stock (#50).

  - European options, and American options with no dividend before expiry, are unchanged.
  - The Bjerksund–Stensland and Barone-Adesi–Whaley engines price these contracts on a small
    finite-difference grid, reported as `diagnostics.method: 'dated-dividend-grid'`.
  - `extendedGreeks` on these contracts now returns the first-order Greeks with a
    `greeks.unsupported_by_engine` warning. The higher-order values it returned before came from the wrong prices.
  - Implied volatilities solved from American prices with dated dividends change accordingly.

  The probability of touching a price no longer returns `NaN` when the drift is very large against the
  volatility (#15).

## 0.1.10

### Patch Changes

- c401154: **Behavior change: `callWall`, `putWall` and `zeroGamma` from `exposure().levels()` change meaning.**
  The structure-exposures operation and its MCP tool report the same three levels, and `netDrift()` the
  same `zeroGamma`.

  - `callWall` is now the strike strictly above spot where |call GEX| most exceeds |put GEX|, and
    `putWall` the strike strictly below spot where |put GEX| most exceeds |call GEX|, each summed across
    expiries. Before, each was the strike with the largest call or put GEX anywhere, so both walls were
    often one strike, and a wall could sit on the wrong side of spot. Either is now `null` when no strike
    on its side qualifies. The lower strike wins a tie.
  - `zeroGamma` is now the price nearest spot where net GEX turns from negative below to positive above.
    It was the nearest sign change in either direction, which could have long gamma below it and short
    gamma above. This reads positive GEX as long gamma, so a convention that reverses the signs
    reverses which prices qualify. `gammaFlips` still lists every sign change in both directions.
  - `zeroGamma` and `gammaFlips` now search 50% either side of spot instead of 20%, so a level that was
    `null` can now be a price. `levels({ zeroGammaRange })`, `netDrift({ zeroGammaRange })` and the
    operation's `zeroGammaRange` input set another fraction, above 0 and below 1. `0.2` brings back the
    old width, but not the old rule.
  - `levels()` and `netDrift()` now place each flip to within about 0.01% of spot. They drew a straight
    line across a 0.5% step before, so a flip could move when only spot did.
  - The wider search costs more. The first `levels()` or `netDrift()` call evaluates the book at 201
    prices instead of 81, plus 6 for each flip, so it takes about 2.5 times as long. A later call with
    the same `zeroGammaRange` on the same profile reuses that search, so the structure-exposures
    operation searches once for both.
  - Net GEX that only fades to, or touches, exactly zero is no longer counted as a flip. A flip needs
    opposite signs on its two sides.

  Add `gammaWalls({ spot, byStrike })` and `zeroGammaLevels({ spot, profile })`, the same selections for
  exposures you already have, such as an `exposureFromGreeks` report. `zeroGammaLevels` searches every
  price in the profile you give it, however far from spot, so the profile sets the range. It draws each
  crossing's line between the two points you give, where `levels()` first narrows the step, so on a
  0.5%-of-spot grid the two can differ by up to about 0.1% of spot near the close on an expiry day.
  `gammaWalls` compares sizes, so give it rows with one sign per option type, as a convention does.

## 0.1.9

### Patch Changes

- Publish both packages through npm trusted publishing. The MCP server now carries a provenance attestation, like the SDK; 0.1.8 was its one-time manual first upload. No API or behaviour changes.

## 0.1.8

### Patch Changes

- 030b09f: Prepare the optional MCP server for npm. A successful tool call's text block now repeats the result's
  diagnostics warnings after the summary (at most five), so a host that shows the model only text still
  sees cautions such as `volatility=22 implies 2200%`; `structuredContent` is unchanged. The MCP package
  requires `@modelcontextprotocol/sdk` ^1.29.0, carries its MCP Registry name (`mcpName`), and its README
  covers installation and per-client setup. VS Code setup uses the portable `mcpServers` format in
  `.mcp.json`.
- 45339e5: Publish the MCP server on npm. Each release now uploads `@insiderfinance/totalfinance-mcp` after the SDK
  it depends on, from the same approved bytes, and checks both from the registry. Run it with
  `npx -y @insiderfinance/totalfinance-mcp`; the docs, `llms.txt` and the package README use that command.
- 5e9562c: Add seven streaming technical studies, including classic Stochastic Momentum Index and McClellan breadth. A composite study emits a point only once every field exists, like MACD, and SMI and its signal are bounded to ±100. Detect ten named chart patterns with timestamped confirmation and measured targets, inspect support/resistance and momentum intervals, and extract high-volume nodes from bars or trades. Add `openingMarubozu` to the candlestick catalog with the adaptive long-body rule. Qualified TAAPI study names preserve the existing bare SMI Ergodic alias.

  Add fair-value gap tracking, session range history, candle volume splits and anchored delta, multi-touch trendlines, ZigZag structure, automatic Fibonacci and RSI-pivot divergence reports, plus registered mathematical transforms and regression residual error. Session ranges and anchored delta accept UTC periods, US equities venues (holidays, early closes and DST, with extended hours ending four hours after the close) and supplied exchange sessions. The US equities calendar takes each bar's length (`barIntervalMs`): intraday bars are placed by their start and flagged when a session boundary falls inside them, while daily and weekly candles hold the sessions they overlap and are flagged when they mix periods or span time outside the selected session. `sessionAlignedBars: true` declares a feed whose bars end at session boundaries. Placement never depends on later bars, and bars whose declared spans overlap are flagged because their shared trading counts twice. Chart reports warn when every timestamp looks like Unix seconds, and classified volume accepts float sums within a relative 1e-9.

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

## 0.1.7

### Patch Changes

- 6329802: Fix the Bjerksund–Stensland American approximations (2002, its `bjerksundStensland()` alias, and
  1993). For valid low-volatility inputs they returned a NaN price, which the no-arbitrage postcondition
  refused, or a NaN Greek. The cause was a reflection power `(I/S)^κ` that overflowed while its matching
  normal tail underflowed. The published formulas are now evaluated in the log domain with
  cancellation-free, scale-free boundary algebra. Every previously failing case now prices to the exact
  model value, ordinary results are unchanged to rounding, and very large and very small monetary scales
  work. The model, floor and result shapes are unchanged.

  The finite-difference Greeks of the closed-form American approximations (Barone–Adesi–Whaley and
  Bjerksund–Stensland), and the European digital's extended Greeks, now use scale-aware default bumps.
  Each is the previous reference bump, capped at a hundredth of its coordinate's natural scale: S·σ√T for
  spot, σ for volatility, T for time, and σ/√T for rate and carry. So a bump changes only for a narrow
  distribution: spot when σ√T < 0.1, volatility when σ < 10%, time when T < 0.01 years, and rate when
  σ/√T < 0.01. For these engines a one-day, 1%-vol at-the-money call previously reported delta 6.4%
  low and gamma 21% low; it is now within 1e-5 of the analytic values. Next to the exercise boundary,
  these engines' one-sided stencils, described below, are less accurate (up to about 4e-4 of a
  normalized Greek at one day and 1% vol).

  Lattice, Crank–Nicolson, Monte-Carlo, SABR and Heston Greeks keep their previous bumps. Discretized
  prices have node-level kinks that a finer bump would difference, and Monte-Carlo differences are
  variance-limited, so at very short expiry and low volatility those Greeks stay resolution- or
  variance-limited as before. Lattice and Crank–Nicolson Greeks also keep their central stencils, and
  are unchanged. For the closed-form American approximations, where a stencil would straddle the
  early-exercise switch, the Greek is differenced one-sided on the branch holding the base point, so an
  exercised contract reports delta ±1 and zero gamma, vega, theta and rho. Units and explicit step
  controls are unchanged, and the bumps used are disclosed in `diagnostics.finiteDifferenceBumps`.

  The finite-difference engines also refuse a non-finite Greek with `postcondition.non_finite_result`
  instead of returning it silently. The American implied-volatility inversion no longer computes unused
  Greeks while repricing.

- c2a527e: Add a visible npm package link beneath the homepage install command.

## 0.1.6

### Patch Changes

- 1b690aa: Variances, covariances and correlations that were computed as `Σx² − n·mean²` now use centered
  moments, so values that share a large constant offset no longer cancel to rounding noise.

  - `Position.monteCarloProbability()` reports an accurate `expectedValueStandardError` when every
    path pays nearly the same large amount. A deep in-the-money put (strike 1,000,000, spot 1,
    1,000 paths) reported about 300 times the true sample standard error; it now matches an
    exact-arithmetic reference to about 1e-15 relative.
  - The technical-analysis `covariance`, `rSquared`, `rollingRegression`, `correl`, `beta` and `cti`
    indicators are numerically stable on price-level inputs. A flat window of `0.1` regressed to
    slope `-1024` instead of `0`, flat windows correlated at about `±1e-7` or `NaN` instead of `0`,
    and BTC-sized prices moving by ticks gave a slope of `1.042` against a true `0.987`. Correlations
    stay within `[-1, 1]` and `rSquared` at most `1`; rounding put a perfect relationship one unit
    in the last place outside, so `Math.acos(correl)` could return `NaN`.
  - `probabilityOfBacktestOverfitting` ranks configurations exactly. It sums each block's returns
    and squared returns as exact integers and compares Sharpe ratios by cross-multiplication, so
    rounding can no longer change a ranking. A constant-return (cash-like) configuration scores the
    zero-variance Sharpe of `0` at every return level; at `0.0007` per period, rounding noise had
    scored it at about `1e7`, winning every split and reporting PBO `0`. Configurations with the
    same returns in a different order within blocks now tie, where rounding could report PBO `1`;
    returns a few representable steps apart rank as exact arithmetic does. On 12,870 splits of
    2,520 rows × 200 configurations, PBO takes about 0.6 s, up from 0.2 s.

  Seeded draws, probabilities, quantiles and `monteCarloProbability()` expected values are
  unchanged. On ordinary inputs the corrected statistics move only by floating-point rounding.

## 0.1.5

### Patch Changes

- 820314e: Add opt-in research data-provider contracts and a bounded compatibility kit at core/data and
  core/data-conformance. Keep provider packages external and all ordinary compute imports free of
  credentials and fetching. Preserve incomplete financial terms, unknown times, source quality and
  coverage limitations; these contracts grant no execution authority.

  Add the SDK-owned consumer data view: direct-source binding, direct query/optional discovery,
  explicit native closePrices/OHLCV arrays and retained raw source pages. Preserve field-specific
  missing-input refusals without blanket quality/history bans or provider dependencies in compute.

  C3 adds the TotalFinance-owned `data.connect(provider)` research workflow at the root namespace
  and `/data`, with bounded terminal price-bar windows, retained source pages and lazy strict native
  array views for existing calculations. Advanced provider query remains one page. New workflow
  budget refusal is distinct from upstream allowance exhaustion; no provider, credential or HTTP
  implementation enters ordinary compute. Terminal pagination does not assert continuous coverage, source freshness or trade eligibility.

  Improve connector authoring with a natural homogeneous raw-page return type, controlled actionable
  mapping diagnostics and an independently installed no-key starter. Reject contradictory adjustment
  facts and negative normalized option premiums; order same-term contracts by actual source IDs without
  inventing identities. Preserve unknown financial inputs, caller-fixture blame and source metadata.

  C5 simplifies authoring with protocol2 sources, original queries on every page and SDK-owned
  normalization. Add finite capability negotiation, cross-copy safe errors, actual timestamped bars,
  explicit consumed-work checkpoints/resume and field-specific research-quality choices with retained
  originals/decisions. Keep clean data.connect/priceBars/existing-SMA use unchanged and all acquisition
  synthetic/offline until separately configured access; no financial defaults or implicit execution.

  Release policy: the maintainer explicitly selected continued 0.1.x releases and authorized 0.1.5
  for current main after PR #26 merged. The original minor intent is released under that patch
  override; the preview provider-neutral protocol is an addition, not a reclassified bug fix. The
  InsiderFinance provider/API remains private and unlaunched. This release does not publish provider
  or optional MCP packages, deploy a site, grant access or enable trading.

- 7c1e932: Keep the original task-first TotalFinance homepage at `/`, changing only its logo and brand colors,
  and expose the developer workbench under `/docs/totalfinance/` using the same layout. This changes
  the already merged website; its implementation did not change SDK calculations. This release
  publishes the refreshed npm README without deploying the website.

  Add the supplied brand's editable SVG recreation, favicon/Apple icons and social preview card,
  plus static Vercel configuration and a step-by-step deployment guide.

  Refresh the project README with homepage, documentation and npm links, a direct quickstart,
  concise feature coverage and agent setup, and remove repeated version caveats.

  Recover the original Next.js/Fumadocs marketing homepage and dependent site components from the
  earlier design worktree. Apply the supplied TotalFinance branding, keep the documentation mount,
  and remove prominent development/unpublished status banners without changing release evidence.

  Finish the calculator's green control accents and fix the restored docs MCP adapter's Node ESM
  startup, with a cold emitted-module regression and a Web Request entrypoint for Vercel.

  Use finance in the headline, remove the unlaunched Discord link, expose the Library navigation,
  clarify complete API-reference links, and use neutral code-panel colors. README documentation
  links target InsiderFinance and include its linked credit.

  Keep one header brand, group version/GitHub/npm links in the sidebar, and label the homepage's
  documentation navigation View Docs. Explain the shared docs prefix in the deployment guide.

  Point the homepage's public documentation entry links to InsiderFinance, including shared-header
  navigation, agent links, library/calculator cards, footer and mobile navigation.

  For npm 0.1.5, preserve the branding, badges and concise examples; point documentation links to
  verified public TotalFinance pages while the InsiderFinance production docs routes are unavailable.
  Describe the preview SDK connector protocol separately from the private provider/API integration,
  retain source-checkout MCP setup and the no-key synthetic journey, and remove its obsolete fixed
  SDK-tarball version so the independently installed example follows the tested SDK version.

## 0.1.4

### Patch Changes

- e6f088c: Repair numerical correctness in loans, IRR and composed returns, strategy break-evens, analytic option premiums, Kirk effective volatility, sample-centered GARCH, and Monte Carlo uncertainty. Singular covariance diagnostics now use null with a reason instead of infinite metadata. Clarify the existing HC1 correction in HAC documentation.

  Supported call shapes and financial conventions are preserved. Unresolved analytic-premium cancellation and unrepresentable loan amortization receive explicit precision refusals. Loan schedules sum actual principal entries and reconcile only bounded arithmetic drift in the final installment. Positive Monte Carlo standard errors may accompany a null confidence interval when its endpoints cannot be represented around the estimate; this reporting limit does not change estimator convergence. Validate indefinite covariance before optimization, preserve term-relative IRR convergence and root ambiguity, and commit batch output buffers only after every row succeeds. Unavailable IV pricing trials retain the existing no_bracket reason with optional explanatory detail, including through the rich facades; the supported closed reason unions are preserved. Near-interest-only balloon loans reconcile only propagated roundoff capped at 1e-10 of original principal. Covariance validation uses a scale-normalized validation-only factorization without changing the supplied covariance. Kirk cancels common risk-free carry algebraically for zero-strike exchanges and guards unresolved general-strike moneyness. Caller-buffer pricing reuses logarithms and documents its temporary storage for atomic writes.

  Release tradeoffs: repeated reviewer comparisons against main find roughly 35% slower columnar Black–Scholes pricing and 4–6x slower IRR for the tested workloads. These correctness and atomic-write costs are accepted for this patch; focused performance work remains separate. Installed expert BSM/Black76 bundles are about 5.5 KiB with esbuild (about 3.2 KiB with Rollup), and the facade is about 15.2 KiB with esbuild. Module/dependency exclusions remain enforced. Extreme compounded loan horizons and unresolved option precision remain explicit refusals. The existing closed IV reason union is preserved; no_bracket means no usable bracket was established and does not prove that a root exists.

## 0.1.3

### Patch Changes

- 8a8c8f8: Use supplied asset classification when preflighting a held instrument while preserving ledger economic terms. Reconcile selected plans without treating other plans' journaled fills as missing, retaining orphan detection. Report only newly applied portfolio events on retries and mixed duplicate batches.
- Add narrow income/balance inputs for single-statement ratios while preserving complete-statement calls and cross-statement validation. Add explicit portfolio creation and bounded handle inspection, and expose journal-derived currentOrders alongside immutable paper submission receipts.

  Add an explicit source-bar to OHLCV projection, bounded repeated-row error summaries, stable deduplicated mark-age warnings, recursive screen-predicate discovery, category guidance and calendar coverage diagnostics. Support real zero estimated-cost/slippage ceilings. Expose compatible declarative vectorized SDK controls and executable task-first recovery/research/cost/lag guidance.

  Release policy: the maintainer explicitly selected continued 0.1.x releases. This cut retains the already merged additive reference-price helpers and disclosed-holdings partitions as additions; their pending minor intents are released under the authorized patch override, not reclassified as bug fixes. Existing supported calls and result meanings remain compatible. Draft connector PR #26 and performance PR #12 are excluded. This is release preparation, with no merge, publication or deployment authorization.

- 67134bf: Faster New York market-day lookups, and so faster flow analysis, with every result unchanged.

  `usEquityMarketDayIndex` (and `usEquityMarketDateUtcMs`) read the New York calendar date from
  `Intl` on every call, and `flow()` asks for it twice per print to flag 0DTE trades: on a
  50,000-print session that was about three quarters of `flow()`. The day is now remembered per UTC
  clock hour. The first instant asked about in an hour is read exactly, as before; the second visit
  reads the hour's two ends and, when they agree, stores the date. A session of prints reads `Intl`
  three times per cacheable hour while its entry remains resident, instead of twice per print. A
  one-off call keeps the same Intl-read count, with added cache bookkeeping. An hour whose New York
  date changes inside it (before 1883, under local mean time) is still answered exactly every time:
  its second visit costs three reads (both ends plus the requested instant), and later visits cost
  one. The 8,192-entry cache is private to each module instance, including each worker's own instance;
  eviction restarts the first-visit/confirmation sequence. Invalid input still throws the same error.
  `flow()`, `optionFlowDrift()`, exposure's 0DTE buckets, earnings day counts and the backtest option
  chain all share the gain.

- 51599ae: Avoid rebuilding the freshly parsed JSON tree when restoring canonical artifacts. Non-finite
  wrappers, prototype-sensitive keys, independent decoded results, and serialization rules are unchanged.
- 2189afe: Add `valuation.convertPriceLevel` and the focused `valuation/price-levels` import for approximate two-way price-level mapping using explicit reference prices or a directed target-per-source ratio. The browser-safe facade includes `.explain()`, optional descriptive unit labels, typed boundary validation, numeric overflow/underflow refusals, and an optional schema import at `valuation/schemas`. No ticker ratios, quote retrieval or instrument economics are inferred.

  Add three-price named helpers in both directions for ES/SPY, NQ/QQQ, YM/DIA, RTY/IWM, SPX/SPY, NDX/QQQ, RUT/IWM and DJIA/DIA. Helpers include `.explain()` and separate closed schemas, share the generic arithmetic, and supply descriptive units without hardcoding market ratios. Generic unit labels are optional metadata; an unlabeled explained result reports `resultUnit: null`. DJIA means the full Dow Jones Industrial Average, not DJX.

- 538163a: Add compareDisclosedHoldingPartitions for caller-supplied common-stock reporting partitions, exact reported changes on stable no-reference bases, and complete-universe partition weights/concentration. Reference-bearing or changed-basis groups remain explicit uncompared observations; the existing disclosed-holdings API is preserved.

## 0.1.2

### Patch Changes

- 2d1c727: Compare caller-supplied disclosed holdings with exact decimal reported changes, explicit completeness
  and discretion review, and weights and concentration for complete supported reported universes.
  The new portfolio API preserves unresolved observations and never infers trades or ownership shares.
  It includes literal value-scale types, typed review codes, and a structured echo of the chosen policy.
- b5ae781: Faster supplied-Greek exposure and gamma sweeps, and supplied exposure without breakdowns.

  - `exposureFromGreeks({ …, breakdowns: false })` leaves `byStrike` and `byExpiry` out of the report,
    for a caller that aggregates the contributions itself: no grouping and no per-group exact totals
    (two thirds of the summation). Contributions, aggregate, coverage and diagnostics are unchanged;
    `assumptions.breakdowns` echoes the flag. Omitted or `true` is the released report. The report
    type follows the flag (`SuppliedExposureBreakdownsFor`).

  Every existing result is unchanged bit for bit:

  - `exposureFromGreeks` is about 36% faster on a large chain (8,114 quotes: 41.5 → 26.7 ms). Exact
    summation (`stableSum`) uses indexed loops instead of a destructuring swap and the iterator
    protocol; the check that a result holds no non-finite number formats a path only when it finds
    one; and parsed expiry labels are remembered (failures still throw every time).
  - A gamma-only Black–Scholes selection (`blackScholesEvaluateMany(…, { outputs: ['gamma'] })`,
    `blackScholesEvaluateManyInto(…, { gamma })`, `gammaExposure`, zero-gamma sweeps) runs its own
    row loop, and a zero rate or yield skips its discount exponential: 40.6 → 25.7 ns per gamma.

## 0.1.1

### Patch Changes

- 85c2c2c: Compute only the Black–Scholes outputs and exposures you ask for.

  - `blackScholes.delta`, `.gamma`, `.theta`, `.vega` and `.rho` return one Greek (with `.explain`);
    `blackScholes.evaluate({ ...input, outputs })` returns exactly the selected outputs, typed
    precisely for literal selections. Values are bit-identical to `blackScholes.greeks`,
    `blackScholes.price` and `blackScholes.extendedGreeks`; gamma alone evaluates no cumulative normal.
  - `blackScholesEvaluateMany(columns, { outputs })` and
    `blackScholesEvaluateManyInto(columns, { gamma: buffer })` on `@insiderfinance/totalfinance/options/batch` run a selection over columnar
    chains. The `Into` form validates columns, row values and buffers before its first write, never
    touches elements past the row count, and refuses overlapping storage.
  - `blackScholesPriceMany` with `greeks: true` is now a single pass (no per-row validating Greek
    call); results are unchanged. `blackScholesPriceManyInto` now validates row values before
    writing instead of returning `NaN` for a non-positive or non-finite row, and both refuse a
    non-finite `type` and non-array columns.
  - `exposure({ ..., metrics })` computes only the selected exposures; omitting `metrics` returns the
    full profile exactly as before. Rows and totals carry only computed metrics (never zero-filled),
    `atSpot` re-evaluates only the selected GEX/DEX, the zero-gamma sweep evaluates gamma alone, and
    `levels()`, `netDrift()` and `scenarioMap()` compute what they need. New shortcuts:
    `gammaExposure`, `deltaExposure`, `vegaExposure`, `thetaExposure`, `vannaExposure`,
    `charmExposure`, `vommaExposure`, `speedExposure`, `colorExposure`.
  - `exposureFromGreeks({ ..., metrics: ['gex'] })` needs only supplied gamma (and `['dex']` only
    delta); omitting `metrics` keeps the existing report.
  - Validating a date-labelled US-equity expiry no longer constructs an `Intl.DateTimeFormat` per call.
  - Corrections: a negative `minTimeToExpiry` no longer admits expired contracts as `NaN` exposure;
    unknown metric names passed to `byStrike`, `byExpiry` or `scenarioMap` are typed errors; and color
    exposure under `gammaUnit: 'perPoint'` now uses the per-point GEX scale (`S`, not `S²·0.01`), so it
    matches the change in the profile's own per-point GEX as a day elapses. It was `spot·0.01` times
    too large; the default `per1PercentMove` values are unchanged. The `totalfinance.structure.exposures`
    operation reports the corrected value too.
  - A batch row value must be a number: a plain-array column holding `"100"`, `true` or `100n` is
    refused with a typed error naming the column and row, before anything is written.
  - New error code `input.duplicate_entry` for a selection that names an entry twice, and the core
    helper behind every selection, `requireSelection(functionName, field, value, allowed)`: it
    returns a dense copy in request order and refuses a non-array, an empty list, a sparse hole, an
    unknown name (with a suggestion) and a repeat.
  - No MCP, HTTP or CLI operation changes; the MCP package versions with the library (fixed group).
  - Selection result types promise only what is certain: a name is required only when every possible
    selection holds it (core's `GuaranteedSelection`), so `c ? ['gamma'] : ['delta']` or a
    union-valued element gives optional properties.
  - Type note: `exposure` and `exposureFromGreeks` are generic over their selection, so
    `Parameters<typeof …>` and `ReturnType<typeof …>` describe the general (dynamic-selection) form.
    Name `ExposureInput`/`ExposureProfile` and `SuppliedExposureInput`/`SuppliedExposureReport`
    directly for the full-profile types; their shapes are unchanged.
