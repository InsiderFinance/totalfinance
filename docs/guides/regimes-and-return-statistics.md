# Market regimes, tomorrow's volatility and a Sharpe ratio for returns that carry over

Three questions you can ask of a list of returns. Every block below runs in CI
(`docs/examples/guides.test.ts`).

| Question                                                | Function                                        |
| ------------------------------------------------------- | ----------------------------------------------- |
| Is the market calm or volatile, and for how long?       | `fitMarketRegimes`, `marketRegimeProbabilities` |
| What volatility does a GARCH model expect tomorrow?     | `garchConditionalVariance`                      |
| Is my Sharpe ratio too high because returns carry over? | `autocorrelationAdjustedSharpe`                 |

The examples share these invented daily returns: 1,000 days at about 10% volatility, with a stretch at
about 32% from day 600 to day 800.

```ts
import { mulberry32 } from '@insiderfinance/totalfinance/math';

const random = mulberry32(42);
const normal = () =>
  Math.sqrt(-2 * Math.log(1 - random.next())) * Math.cos(2 * Math.PI * random.next());
const returns = Array.from(
  { length: 1_000 },
  (_, day) => 0.0005 + normal() * (day >= 600 && day < 800 ? 0.02 : 0.006),
);
```

## Calm or volatile

`fitMarketRegimes` sorts a return series into regimes, from the calmest to the most volatile. It is a
hidden Markov model: each regime has its own average return and volatility, and a fixed chance of giving
way to another each day.

```ts
import {
  fitMarketRegimes,
  marketRegimeProbabilities,
} from '@insiderfinance/totalfinance/volatility';

const fit = fitMarketRegimes(returns);
const calm = fit.regimes[0]!;
const volatile = fit.regimes[1]!;
if (!fit.converged) throw new Error('check this before you use a fit');
if (Math.abs(calm.annualizedVolatility - 0.1) > 0.01) throw new Error('about 10% when calm');
if (Math.abs(volatile.annualizedVolatility - 0.32) > 0.03) throw new Error('about 32% when not');
```

Each regime also reports `longRunShare`, the share of time spent in it, and `expectedDurationPeriods`,
how long a stay lasts on average. Both need returns in which each regime ends at least once, and a
warning appears when one never does.

`marketRegimeProbabilities` says how likely each regime was on each day:

```ts
const history = marketRegimeProbabilities({ fit, returns });
const day = (index: number) => history.filteredProbabilities[index]!;
if (!(day(500)[0]! > 0.9)) throw new Error('day 500 was calm');
if (!(day(700)[1]! > 0.9)) throw new Error('day 700 was volatile');
```

It returns two versions, and the difference matters:

- **`filteredProbabilities`** use returns up to and including that day. Use these to trade or backtest.
  You know a row only after that day's close, so act on it from the next day.
- **`smoothedProbabilities`** also use the days after it. They label history better, and they would leak
  the future into a backtest.

The fit itself has read every return you gave it. For an honest backtest, fit on the past and classify
what came after:

```ts
const earlier = fitMarketRegimes(returns.slice(0, 850));
const later = marketRegimeProbabilities({ fit: earlier, returns: returns.slice(850) });
if (!later.filteredProbabilities.every((row) => row[0]! > 0.5))
  throw new Error('calm from day 850');
```

Stopping at day 700 instead, in the middle of the volatile stretch, would give a fit that has never seen
one end. It would keep calling the market volatile for weeks after it calmed down.

**Check that there are regimes at all.** The fit finds as many as you ask for, even in returns that have
only one. Compare `bayesianInformationCriterion` with `singleRegimeBayesianInformationCriterion`. Lower
is better, and a warning appears when one regime does as well.

```ts
const steady = Array.from({ length: 800 }, () => normal() * 0.01);
const warnings = fitMarketRegimes(steady).diagnostics.warnings.map(({ message }) => message);
if (!warnings.some((message) => message.includes('one normal distribution'))) {
  throw new Error('steady returns have no regimes to find');
}
```

**Look out for a single crash or bad price.** One extreme return can take a regime for itself. A warning
says so, and the regime comes last. Fit again without that day.

## Tomorrow's volatility

`fitGarch` gives you the parameters of a GARCH(1,1) model. `garchConditionalVariance` runs them over your
returns, so you know where volatility stands now.

```ts
import {
  fitGarch,
  garchConditionalVariance,
  garchForecast,
} from '@insiderfinance/totalfinance/volatility';

const garch = fitGarch(returns);
const path = garchConditionalVariance({ fit: garch, returns });
const annualized = (variance: number) => Math.sqrt(variance * 252);
if (!(annualized(path.conditionalVariances[750]!) > annualized(path.nextVariance))) {
  throw new Error('the model expected more on day 750 than it does tomorrow');
}
```

`standardizedResiduals` are the returns in units of the volatility expected that day. A value of −3 is a
three-standard-deviation loss for that day, however calm or wild the market was.

To look further ahead, pass `nextVariance` to `garchForecast`. Its path starts the day after tomorrow,
because tomorrow is `nextVariance` itself:

```ts
const ahead = garchForecast({ fit: garch, lastVariance: path.nextVariance, horizonPeriods: 20 });
const nextMonth = [path.nextVariance, ...ahead.variancePath];
if (nextMonth.length !== 21) throw new Error('tomorrow, then 20 more days');
```

Two fits need one more number, and an error asks for it:

- A fit made with `mean: 'sample'` removed the average return first. Pass that average as `meanReturn`.
- When volatility changed level partway through the returns, the fit may have no usable long-run
  variance to start from. Pass the average squared return as `initialVariance`.

## A Sharpe ratio for returns that carry over

The usual Sharpe ratio is annualized with the square root of time. That is right only when one return
says nothing about the next. Funds that hold assets with stale or smoothed prices break this: a good
month runs into the next, and their Sharpe ratio comes out too high.

```ts
import { autocorrelationAdjustedSharpe } from '@insiderfinance/totalfinance/performance';

// 20 years of months, each carrying 40% of the last one's surprise.
let carried = 0;
const monthly = Array.from({ length: 240 }, () => {
  carried = 0.4 * carried + 0.015 * normal();
  return 0.008 + carried;
});
const { value: ratio } = autocorrelationAdjustedSharpe(monthly, {
  periodsPerYear: 12,
  maximumLag: 11,
});
if (!(ratio.adjustedSharpe! < ratio.sharpe!)) throw new Error('the usual ratio was too high');
if (!(ratio.varianceRatio! > 1)) throw new Error('because gains and losses run on');
```

`maximumLag` is how many periods back may still matter. For monthly returns, 11 gives Lo's published
formula. Leave it out for daily returns: the default looks back about a week or two, and a full year of
daily lags would be mostly noise.

The correction needs a long record: at least ten returns for each lag, which is ten years of months for
`maximumLag: 11`. On a shorter one it tends to raise the ratio even when returns are independent, and a
warning says so. Use a smaller `maximumLag` there.

`tStatistic` and `pValue` test whether the average excess return differs from zero, with the same
correction. They do not allow for having tried many strategies. Use `deflatedSharpeRatio` in
`@insiderfinance/totalfinance/risk` for that.

## Sources

- Hamilton, J. D. (1989). "A New Approach to the Economic Analysis of Nonstationary Time Series and the
  Business Cycle". _Econometrica_ 57(2), 357–384.
- Hamilton, J. D. (1990). "Analysis of Time Series Subject to Changes in Regime". _Journal of
  Econometrics_ 45, 39–70.
- Kim, C.-J. (1994). "Dynamic Linear Models with Markov-Switching". _Journal of Econometrics_ 60, 1–22.
- Bollerslev, T. (1986). "Generalized Autoregressive Conditional Heteroskedasticity". _Journal of
  Econometrics_ 31, 307–327.
- Lo, A. W. (2002). "The Statistics of Sharpe Ratios". _Financial Analysts Journal_ 58(4), 36–52.
- Newey, W. K. and West, K. D. (1987). "A Simple, Positive Semi-definite, Heteroskedasticity and
  Autocorrelation Consistent Covariance Matrix". _Econometrica_ 55(3), 703–708.
- Newey, W. K. and West, K. D. (1994). "Automatic Lag Selection in Covariance Matrix Estimation". _Review
  of Economic Studies_ 61(4), 631–653.

The tests check these functions against values computed outside this library. The
[specification](../specs/regimes-and-return-statistics.md) lists them.
