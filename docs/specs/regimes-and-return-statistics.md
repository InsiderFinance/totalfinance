# Market regimes, the current GARCH variance and a Sharpe ratio for dependent returns

> Status: in review. Authorized 2027-01-01 by the maintainer. Each calculation is built from the
> original source it cites. Follows [trade costs and position odds](./trade-costs-and-position-odds.md).

## Outcome

Three questions a trader asks of a return series that no export answers today:

| Question                                                               | Function                                        |
| ---------------------------------------------------------------------- | ----------------------------------------------- |
| Is the market calm or volatile right now, and how long do spells last? | `fitMarketRegimes`, `marketRegimeProbabilities` |
| What volatility does my GARCH fit expect tomorrow?                     | `garchConditionalVariance`                      |
| Is my Sharpe ratio inflated because returns carry over?                | `autocorrelationAdjustedSharpe`                 |

The first three functions live in `@totalfinance/volatility`, the last in `@totalfinance/performance`.

## What already existed

- `stickyRegime` is about how a volatility surface moves with spot. Nothing finds regimes in returns.
- `fitGarch` returns parameters and `garchForecast` needs `lastVariance`, the variance today. Nothing
  computed that number, so a caller had to write the recursion before the forecast was usable.
- `sharpe` annualizes with the square root of time. `probabilisticSharpeRatio` and
  `deflatedSharpeRatio` allow for skew, fat tails and repeated trials, but not for dependence between
  returns. `acf` and `ljungBox` detect it without saying what it does to the Sharpe ratio.

## Non-goals

- No regime-dependent autoregression, no Student-t regimes and no time-varying moving probabilities.
- No choice of regime count for the caller. The fit reports the score to compare.
- No GARCH orders beyond (1,1) and no change to how `fitGarch` fits.
- No saved-model artifact for a regime fit. The result is plain data, so `JSON.stringify` keeps it.
- No new warning or error codes, subpath, MCP tool or workflow operation.

## Decisions

### D1. `fitMarketRegimes`

Sources: Hamilton (1989), _Econometrica_ 57(2), 357–384, for the filter. Hamilton (1990), _Journal of
Econometrics_ 45, 39–70, for the estimates. Kim (1994), _Journal of Econometrics_ 60, 1–22, for the
smoother.

- Each return is normal with the mean and variance of its regime. Regimes follow a Markov chain.
- `regimeCount` is 2 (default), 3 or 4. The default is echoed.
- The fit maximizes the likelihood by expectation–maximization. The starting distribution is free, as
  Hamilton (1990) allows, so every step has a closed form and never lowers the likelihood.
- The likelihood has several peaks. The search starts from eight points, one from the sizes of the
  returns and seven from `seed`, and finishes the best three. The same seed gives the same fit.
- Regimes come back from the calmest to the most volatile, ordered by the average squared distance of
  their returns from the overall mean. Variance alone would put a lone crash day first.
- A regime that settles on one return has unlimited likelihood. Each variance is held at or above
  0.01% of the variance of all the returns. The floor is echoed, and touching it is a warning.
- A stay longer than the sample is a warning: the returns never show that regime ending.
- The search stops after 500 iterations and says so. Ten thousand returns with no regimes in them take
  a few seconds, and real regimes far less.
- A fit always finds as many regimes as it is asked for. It reports its Bayesian information
  criterion beside that of one normal distribution, and warns when the single one does as well.
- At least 50 returns per regime, as `fitGarch` requires 50. Returns that never vary are refused.
- `longRunShare` and `expectedDurationPeriods` are `null` when the fitted chain has no such number.

### D2. `marketRegimeProbabilities`

- `filteredProbabilities` use returns up to each period and `smoothedProbabilities` use all of them.
  The documentation says which one a backtest may use.
- It starts from the long-run shares, echoed, because that needs nothing from the new returns. Passing
  `fit.initialProbabilities` with the fitted returns reproduces `fit.logLikelihood`.
- `nextProbabilities` and `nextVariance` look one period past the last return.
- Densities are combined as logarithms, so a return hundreds of deviations out cannot divide by zero.

### D3. `garchConditionalVariance`

Source: Bollerslev (1986), _Journal of Econometrics_ 31, 307–327, for the recursion `fitGarch` already
documents.

- The variance at each return uses only earlier returns. `nextVariance` is the one after the last.
- It starts from the fit's `longRunVariance`, echoed. `fitGarch` starts from the average squared
  return instead, which uses the whole sample. Passing that as `initialVariance` reproduces the fit's
  own likelihood.
- A fit whose persistence is at the limit of 0.999999 has a `longRunVariance` tens of times too high, so
  `initialVariance` is required with one. A change in volatility level partway through does this.
- A fit with `mean: 'sample'` does not report the mean it removed, so `meanReturn` is required with
  one and refused as missing. Assuming zero would be silently wrong.
- `garchForecast({ fit, lastVariance: nextVariance, … })` continues the path one period later.

### D4. `autocorrelationAdjustedSharpe`

Source: Lo (2002), "The Statistics of Sharpe Ratios", _Financial Analysts Journal_ 58(4), 36–52,
equation (20). Newey and West (1987), _Econometrica_ 55(3), 703–708, for the standard error. Newey and
West (1994), _Review of Economic Studies_ 61(4), 631–653, for the default lag.

```
varianceRatio  = 1 + 2 · Σ (1 − k / (maximumLag + 1)) · ρₖ      k = 1 … maximumLag
adjustedSharpe = sharpe / √varianceRatio
tStatistic     = mean excess return / √(variance · varianceRatio / observations)
```

- With `maximumLag = periodsPerYear − 1` the weights are `(q − k) / q`, and the result is Lo's
  equation exactly. That suits monthly returns. For daily returns it would sum 251 noisy estimates, so
  the default is the Newey–West rule `⌊4 · (observations / 100)^(2/9)⌋`, capped at one year, echoed.
- One ratio drives both the adjusted Sharpe and the t-statistic, so the two cannot disagree.
- `sharpe` in the result is the library's own `sharpe`, not a second computation.
- Fewer than ten returns for each lag is a warning. With 60 independent months and 11 lags, a simulated
  5% test rejects about 11% of the time and the ratio comes out about 20% too high.

## Evidence

| Calculation                     | Independent values                                                                                            |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------- |
| `marketRegimeProbabilities`     | Every regime path written out for short series. statsmodels' filter and smoother for a long one.              |
| `fitMarketRegimes`              | scipy's general optimizer on a separately written likelihood, for two and three regimes.                      |
| `garchConditionalVariance`      | The `arch` package's recursion. The fit's own likelihood, rebuilt from the path.                              |
| `autocorrelationAdjustedSharpe` | Lo's equation from separately computed autocorrelations, his Table 2, and statsmodels' Newey–West regression. |

Generated reference values come from `tools/golden/generate_regimes_returns.py`, which imports nothing
from TotalFinance. The committed JSON means CI needs no Python.

## Slices

1. Source, exports, unit tests and reference values.
2. Manifest rows, validation roster, first-touch fixtures and count semantics.
3. Guide, docs-site pages and changeset.
4. Derived artifacts, once, and any size ceiling moved from a measurement.

## Exit gate

- [ ] Every independent value above is asserted in a test.
- [ ] Edge cases: one regime is enough, a regime on zeros, returns that never vary, an extreme return,
      a mean the fit removed, a fit with no variance process or no usable start, zero lags, too few
      returns, a lone crash day, a spell that never ends.
- [ ] First-touch, contract, naming, declaration and bundle gates pass.
- [ ] Hosted CI is green on the pull request head.
