/**
 * The Sharpe ratio corrected for returns that depend on earlier returns.
 *
 * Lo, A. W. (2002), "The Statistics of Sharpe Ratios", Financial Analysts Journal 58(4), 36–52,
 * equation (20). The test statistic uses the variance of Newey and West (1987), Econometrica 55(3),
 * 703–708, and the default lag is from Newey and West (1994), Review of Economic Studies 61(4),
 * 631–653. See `docs/specs/regimes-and-return-statistics.md`.
 */

import {
  type Computed,
  ErrorCode,
  InputError,
  ensureFiniteWhenPresent,
  ensureKnownKeys,
  requireArgumentObject,
  requireRepresentableResult,
  warning,
  WarningCode,
} from '@totalfinance/core';
import { acf, normalCdf } from '@totalfinance/math';
import { resolvePeriodsPerYear, resolveRiskFreeRate } from './annualization-internal.js';
import {
  type RiskAdjustedExtra,
  SHARPE_KEYS,
  type SharpeOptions,
  degenerateAwareDiagnostics,
  requireSeries,
  riskAdjustedAssumptions,
  sharpe,
} from './sharpe.js';

/** With fewer returns than this for each lag, the correction is mostly noise and flatters the ratio. */
const MINIMUM_RETURNS_PER_LAG = 10;

/** Options for {@link autocorrelationAdjustedSharpe}. */
export interface AutocorrelationAdjustedSharpeOptions extends SharpeOptions {
  /**
   * How many periods back returns may still matter. Defaults to the Newey–West rule
   * `4 · (observations / 100)^(2/9)`, and never more than a year. `periodsPerYear − 1` gives Lo's
   * formula exactly, which suits monthly returns and is too noisy for daily ones.
   */
  maximumLag?: number;
}

/** What {@link autocorrelationAdjustedSharpe} reports. */
export interface AutocorrelationAdjustedSharpe {
  /** The ordinary annualized Sharpe ratio, as `sharpe` reports it. */
  sharpe: number | null;
  /** Annualized Sharpe ratio with the autocorrelation taken into account. */
  adjustedSharpe: number | null;
  /**
   * Long-horizon variance over what independent returns would have. Above 1, gains and losses run
   * on, and the ordinary Sharpe ratio is too high.
   */
  varianceRatio: number | null;
  /** Autocorrelation of the returns at lags 1 to `maximumLag`. */
  autocorrelations: number[];
  /** Average excess return over its standard error, allowing for the autocorrelation. */
  tStatistic: number | null;
  /** Two-sided probability of a t-statistic this large if the true average were zero. */
  pValue: number | null;
}

/**
 * Sharpe ratio for returns that are not independent, with the evidence that it is not zero.
 *
 * The ordinary Sharpe ratio is annualized with the square root of time, which is right only when one
 * return says nothing about the next. Smoothed or stale prices, as in funds holding illiquid assets,
 * make it too high. Lo found hedge funds overstated by as much as 65%.
 *
 * The correction needs a long record. On a short one it tends to raise the ratio and make the p-value too
 * small, so a warning appears below ten returns for each lag.
 *
 * @example
 * ```ts
 * import { autocorrelationAdjustedSharpe } from '@insiderfinance/totalfinance/performance';
 *
 * const { value } = autocorrelationAdjustedSharpe(monthlyReturns, {
 *   periodsPerYear: 12,
 *   maximumLag: 11,
 * });
 * value.sharpe; // such as 1.9
 * value.adjustedSharpe; // such as 1.3, once each month's carry-over is counted
 * value.pValue; // chance of an average this far from zero by luck
 * ```
 */
export function autocorrelationAdjustedSharpe(
  returns: ArrayLike<number>,
  options: AutocorrelationAdjustedSharpeOptions = {},
): Computed<AutocorrelationAdjustedSharpe, RiskAdjustedExtra & { maximumLag: number }> {
  const functionName = 'autocorrelationAdjustedSharpe';
  requireSeries(returns, functionName);
  requireArgumentObject(functionName, 'options', options);
  ensureKnownKeys(functionName, 'options', options, [...SHARPE_KEYS, 'maximumLag']);
  const periodsPerYear = resolvePeriodsPerYear(functionName, options);
  const riskFreeRate = resolveRiskFreeRate(functionName, options);
  const observations = returns.length;
  ensureFiniteWhenPresent(options.maximumLag, 'maximumLag', functionName);
  const longestLag = Math.max(0, observations - 1);
  const maximumLag =
    options.maximumLag ??
    Math.min(
      Math.floor(4 * (observations / 100) ** (2 / 9)),
      Math.max(0, Math.ceil(periodsPerYear) - 1),
      longestLag,
    );
  if (!Number.isSafeInteger(maximumLag) || maximumLag < 0 || maximumLag > longestLag) {
    throw new InputError(
      `${functionName}: maximumLag must be a whole number from 0 to ${longestLag}, one less than the number of returns; got ${maximumLag}.`,
      { code: ErrorCode.InputOutOfRange, context: { maximumLag, observations } },
    );
  }

  // Equal returns can leave a rounding-sized deviation, which would pass for an enormous ratio.
  const varies = Array.from(returns).some((value) => value !== returns[0]);
  const ordinary = varies ? sharpe(returns, { periodsPerYear, riskFreeRate }) : null;
  let autocorrelations: number[] = [];
  let varianceRatio = Number.NaN;
  let tStatistic = Number.NaN;
  if (ordinary !== null) {
    autocorrelations = acf(Array.from(returns), maximumLag).slice(1);
    // Weights fall in a straight line to zero, which keeps the ratio from going negative. At
    // maximumLag = periodsPerYear − 1 they are the (q − k)/q of Lo's equation (20).
    varianceRatio = autocorrelations.reduce(
      (sum, correlation, i) => sum + 2 * (1 - (i + 1) / (maximumLag + 1)) * correlation,
      1,
    );
    // The standard error divides by n, not n − 1, as Newey and West do.
    tStatistic =
      (ordinary * observations) / Math.sqrt(periodsPerYear * (observations - 1) * varianceRatio);
  }
  const defined = ordinary !== null && varianceRatio > 0;
  const diagnostics = degenerateAwareDiagnostics(
    defined ? 0 : Number.NaN,
    functionName,
    'the returns have no variance to measure (or there are fewer than 2 of them)',
    returns,
  );
  const enough = MINIMUM_RETURNS_PER_LAG * (maximumLag + 1);
  if (defined && observations < enough) {
    diagnostics.warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${functionName}: ${observations} returns are few for a maximumLag of ${maximumLag}. The adjusted ratio tends to come out too high and the p-value too low. Use at least ${enough} returns, or a smaller maximumLag.`,
        'warn',
        { observations, maximumLag },
      ),
    );
  }

  return requireRepresentableResult(functionName, {
    value: {
      sharpe: ordinary,
      adjustedSharpe: defined ? ordinary / Math.sqrt(varianceRatio) : null,
      varianceRatio: defined ? varianceRatio : null,
      autocorrelations,
      tStatistic: defined ? tStatistic : null,
      pValue: defined ? 2 * normalCdf(-Math.abs(tStatistic)) : null,
    },
    assumptions: {
      ...riskAdjustedAssumptions({ periodsPerYear, riskFreeRate }),
      maximumLag,
    },
    diagnostics,
  });
}
