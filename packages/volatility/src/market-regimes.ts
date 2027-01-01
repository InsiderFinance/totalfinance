/**
 * Calm and volatile market regimes: a hidden Markov model with a normal return in each regime.
 *
 * Hamilton, J. D. (1989), "A New Approach to the Economic Analysis of Nonstationary Time Series and
 * the Business Cycle", Econometrica 57(2), 357–384 (the filter), and Hamilton (1990), "Analysis of
 * Time Series Subject to Changes in Regime", Journal of Econometrics 45, 39–70 (the EM estimates).
 * The smoother is Kim (1994), Journal of Econometrics 60, 1–22.
 * See `docs/specs/regimes-and-return-statistics.md`.
 */

import {
  CONVENTIONS_VERSION,
  ErrorCode,
  InputError,
  type QuantWarning,
  WarningCode,
  ensureFinite,
  ensurePositive,
  requireArgumentArray,
  requireArgumentObject,
  requireRepresentableResult,
  suspiciousReturnsWarning,
  validateClosedRequest,
  warning,
} from '@totalfinance/core';
import { mulberry32 } from '@totalfinance/math';
import { VALIDATION_SPECS } from './generated/validation-specs.js';

/** One regime, in units of the returns it was fitted to. */
export interface MarketRegime {
  /** Average return per period in this regime. */
  meanReturn: number;
  /** Variance of the return per period in this regime. */
  variance: number;
  /** `√(variance · periodsPerYear)`, as a decimal. */
  annualizedVolatility: number;
  /** Share of time the model spends here in the long run. `null` when it depends on the start. */
  longRunShare: number | null;
  /** Average length of a stay, in periods. `null` when the model never leaves. */
  expectedDurationPeriods: number | null;
}

/**
 * What {@link fitMarketRegimes} reports. Regimes run from the calmest to the most volatile, by the
 * typical size of their returns.
 */
export interface MarketRegimeFit {
  regimes: MarketRegime[];
  /** `transitionMatrix[from][to]`: the probability of moving between regimes in one period. */
  transitionMatrix: number[][];
  /** Fitted probability of each regime at the first return. */
  initialProbabilities: number[];
  /** Highest log-likelihood found. */
  logLikelihood: number;
  /** Fit quality less a charge for each parameter. Lower is better. */
  bayesianInformationCriterion: number;
  /** The same score for one normal distribution with no regimes. */
  singleRegimeBayesianInformationCriterion: number;
  /** Whether the search settled. Check it before you use the fit. */
  converged: boolean;
  /** Iterations taken from the best starting point. */
  iterations: number;
  assumptions: {
    conventionsVersion: string;
    regimeCount: number;
    observations: number;
    periodsPerYear: number;
    seed: number;
    distribution: 'normal';
    /** Smallest variance a regime may have, so none can collapse onto a single return. */
    varianceFloor: number;
  };
  diagnostics: { warnings: QuantWarning[] };
}

/** Options for {@link fitMarketRegimes}. */
export interface MarketRegimeFitOptions {
  /** Number of regimes: 2 (default), 3 or 4. */
  regimeCount?: number;
  /** Periods per year, for `annualizedVolatility` (default 252). Use 365 for daily crypto returns. */
  periodsPerYear?: number;
  /** Seed for the extra starting points (default `0x72656769`). The same seed gives the same fit. */
  seed?: number;
}

/** Input for {@link marketRegimeProbabilities}. */
export interface MarketRegimeProbabilitiesInput {
  /** The result of {@link fitMarketRegimes}. */
  fit: MarketRegimeFit;
  /** Returns to classify, oldest first, per period and in the units the fit used. */
  returns: number[];
  /**
   * Probability of each regime at the first return. Defaults to the long-run shares. Pass
   * `fit.initialProbabilities` when these are the returns you fitted.
   */
  initialProbabilities?: number[];
}

/** What {@link marketRegimeProbabilities} reports. Each row has one probability per regime. */
export interface MarketRegimeProbabilities {
  /**
   * Using returns up to and including each period, so a row is known only once that period ends. Use
   * these for a backtest, with a fit made on earlier data, and act on them from the next period.
   */
  filteredProbabilities: number[][];
  /** Using every return, including later ones. For labelling history, never for a backtest. */
  smoothedProbabilities: number[][];
  /** Probability of each regime in the period after the last return. */
  nextProbabilities: number[];
  /** Variance of the return in the period after the last one, across all regimes. */
  nextVariance: number;
  /** Log-likelihood of these returns under the fit. */
  logLikelihood: number;
  assumptions: { conventionsVersion: string; initialProbabilities: number[] };
  diagnostics: { warnings: QuantWarning[] };
}

const MAX_REGIME_COUNT = 4;
const MIN_RETURNS_PER_REGIME = 50;
const DEFAULT_SEED = 0x72656769; // 'regi'
/** A regime's volatility may not fall below 1% of the volatility of all the returns. */
const VARIANCE_FLOOR_SHARE = 1e-4;
/** Starting points: one from the sizes of the returns, the rest seeded. */
const START_COUNT = 8;
/** Every start gets this many iterations, and the best few then run until they settle. */
const SCREENING_ITERATIONS = 40;
const FINALIST_COUNT = 3;
const MAXIMUM_ITERATIONS = 500;
/** Settled when an iteration improves the log-likelihood by less than this share of its size. */
const RELATIVE_TOLERANCE = 1e-10;
const PROBABILITY_SUM_TOLERANCE = 1e-9;

const FIT_EXAMPLE = (): string => 'fitMarketRegimes(returns, { regimeCount: 2 })';
const PROBABILITIES_EXAMPLE = (): string =>
  'marketRegimeProbabilities({ fit: fitMarketRegimes(returns), returns })';

const FIT_OPTIONS_SPEC = specificationOf('fitMarketRegimes#1');
const PROBABILITIES_SPEC = specificationOf('marketRegimeProbabilities#0');

function specificationOf(key: string) {
  const specification = VALIDATION_SPECS[key];
  if (specification === undefined) {
    throw new Error(
      `market-regimes: no generated validation spec for '${key}' — run \`pnpm validation:update\``,
    );
  }
  return specification;
}

/** The model itself. `transition` is row-major: `transition[from * count + to]`. */
interface RegimeModel {
  means: Float64Array;
  variances: Float64Array;
  transition: Float64Array;
  initial: Float64Array;
}

/** Reused between iterations. Each holds one row of regime probabilities per return. */
interface RegimeWorkspace {
  predicted: Float64Array;
  filtered: Float64Array;
  smoothed: Float64Array;
}

function createWorkspace(observations: number, count: number): RegimeWorkspace {
  const size = observations * count;
  return {
    predicted: new Float64Array(size),
    filtered: new Float64Array(size),
    smoothed: new Float64Array(size),
  };
}

/** Hamilton's filter. Fills `predicted` and `filtered` and returns the log-likelihood. */
function filterRegimes(
  returns: readonly number[],
  model: RegimeModel,
  workspace: RegimeWorkspace,
): number {
  const { means, variances, transition, initial } = model;
  const { predicted, filtered } = workspace;
  const count = means.length;
  const logWeights = new Float64Array(count);
  let logLikelihood = 0;
  for (let t = 0; t < returns.length; t++) {
    const row = t * count;
    let largest = -Infinity;
    for (let to = 0; to < count; to++) {
      let probability = 0;
      if (t === 0) probability = initial[to]!;
      else {
        for (let from = 0; from < count; from++) {
          probability += filtered[row - count + from]! * transition[from * count + to]!;
        }
      }
      predicted[row + to] = probability;
      const deviation = returns[t]! - means[to]!;
      // Logs, because a return many deviations out has a density too small for a double.
      const logWeight =
        Math.log(probability) -
        0.5 * (Math.log(2 * Math.PI * variances[to]!) + (deviation * deviation) / variances[to]!);
      logWeights[to] = logWeight;
      if (logWeight > largest) largest = logWeight;
    }
    let total = 0;
    for (let k = 0; k < count; k++) {
      const weight = Math.exp(logWeights[k]! - largest);
      filtered[row + k] = weight;
      total += weight;
    }
    for (let k = 0; k < count; k++) filtered[row + k] = filtered[row + k]! / total;
    logLikelihood += largest + Math.log(total);
  }
  return logLikelihood;
}

/**
 * Kim's smoother, run backwards over the filter's output. When `pairs` is given, it also collects the
 * expected number of moves between each pair of regimes.
 */
function smoothRegimes(model: RegimeModel, workspace: RegimeWorkspace, pairs?: Float64Array): void {
  const { transition } = model;
  const { predicted, filtered, smoothed } = workspace;
  const count = model.means.length;
  const last = filtered.length - count;
  for (let k = 0; k < count; k++) smoothed[last + k] = filtered[last + k]!;
  for (let row = last - count; row >= 0; row -= count) {
    let rowTotal = 0;
    for (let from = 0; from < count; from++) {
      let total = 0;
      for (let to = 0; to < count; to++) {
        const expected = predicted[row + count + to]!;
        if (expected === 0) continue;
        const move =
          filtered[row + from]! *
          transition[from * count + to]! *
          (smoothed[row + count + to]! / expected);
        total += move;
        if (pairs !== undefined) pairs[from * count + to] = pairs[from * count + to]! + move;
      }
      smoothed[row + from] = total;
      rowTotal += total;
    }
    // The row adds to 1 but for rounding, which would otherwise build up over a long series.
    for (let k = 0; k < count; k++) smoothed[row + k] = smoothed[row + k]! / rowTotal;
  }
}

/** Replace the model with the one that best explains the smoothed probabilities. */
function updateModel(
  returns: readonly number[],
  model: RegimeModel,
  evidence: { smoothed: Float64Array; pairs: Float64Array; varianceFloor: number },
): void {
  const { smoothed, pairs, varianceFloor } = evidence;
  const count = model.means.length;
  for (let k = 0; k < count; k++) {
    model.initial[k] = smoothed[k]!;
    let moves = 0;
    for (let to = 0; to < count; to++) moves += pairs[k * count + to]!;
    if (moves > 0) {
      for (let to = 0; to < count; to++) {
        model.transition[k * count + to] = pairs[k * count + to]! / moves;
      }
    }
    let weight = 0;
    let sum = 0;
    for (let t = 0; t < returns.length; t++) {
      weight += smoothed[t * count + k]!;
      sum += smoothed[t * count + k]! * returns[t]!;
    }
    if (!(weight > 0)) continue;
    const average = sum / weight;
    let squares = 0;
    for (let t = 0; t < returns.length; t++) {
      squares += smoothed[t * count + k]! * (returns[t]! - average) ** 2;
    }
    model.means[k] = average;
    model.variances[k] = Math.max(squares / weight, varianceFloor);
  }
}

interface RegimeSearch {
  model: RegimeModel;
  logLikelihood: number;
  converged: boolean;
  iterations: number;
}

/** Expectation–maximization from `search.model`, for at most `limit` more iterations. */
function improve(
  returns: readonly number[],
  search: RegimeSearch,
  settings: { limit: number; varianceFloor: number; workspace: RegimeWorkspace },
): void {
  const { limit, varianceFloor, workspace } = settings;
  const { model } = search;
  const pairs = new Float64Array(model.transition.length);
  search.logLikelihood = filterRegimes(returns, model, workspace);
  for (let i = 0; i < limit && !search.converged; i++) {
    pairs.fill(0);
    smoothRegimes(model, workspace, pairs);
    updateModel(returns, model, { smoothed: workspace.smoothed, pairs, varianceFloor });
    const next = filterRegimes(returns, model, workspace);
    search.iterations++;
    search.converged =
      Math.abs(next - search.logLikelihood) <= RELATIVE_TOLERANCE * (1 + Math.abs(next));
    search.logLikelihood = next;
  }
}

/** A model whose regimes start at these means and variances and stay put with probability `stay`. */
function startingModel(start: { means: number[]; variances: number[]; stay: number }): RegimeModel {
  const count = start.means.length;
  const transition = new Float64Array(count * count).fill((1 - start.stay) / (count - 1));
  for (let k = 0; k < count; k++) transition[k * count + k] = start.stay;
  return {
    means: Float64Array.from(start.means),
    variances: Float64Array.from(start.variances),
    transition,
    initial: new Float64Array(count).fill(1 / count),
  };
}

/**
 * Starting points for the search. The first sorts returns by size and gives each regime an equal
 * slice, smallest moves first. The rest are drawn from the seed.
 */
function startingModels(
  returns: readonly number[],
  settings: { regimeCount: number; average: number; variance: number; seed: number },
): RegimeModel[] {
  const { regimeCount, average, variance, seed } = settings;
  const bySize = [...returns].sort((a, b) => Math.abs(a - average) - Math.abs(b - average));
  const sliced: number[] = [];
  for (let k = 0; k < regimeCount; k++) {
    const slice = bySize.slice(
      Math.floor((k * bySize.length) / regimeCount),
      Math.floor(((k + 1) * bySize.length) / regimeCount),
    );
    sliced.push(slice.reduce((sum, r) => sum + (r - average) ** 2, 0) / slice.length);
  }
  const floor = variance * VARIANCE_FLOOR_SHARE;
  const models = [
    startingModel({
      means: new Array<number>(regimeCount).fill(average),
      variances: sliced.map((v) => Math.max(v, floor)),
      stay: 0.95,
    }),
  ];
  const random = mulberry32(seed);
  const deviation = Math.sqrt(variance);
  while (models.length < START_COUNT) {
    const means: number[] = [];
    const variances: number[] = [];
    for (let k = 0; k < regimeCount; k++) {
      means.push(average + deviation * (random.next() - 0.5));
      variances.push(variance * Math.exp(4 * random.next() - 2));
    }
    models.push(startingModel({ means, variances, stay: 0.7 + 0.29 * random.next() }));
  }
  return models;
}

/**
 * Long-run share of time in each regime, or `null` when it depends on where the model starts.
 * Squaring the matrix 60 times takes it 2⁶⁰ periods ahead, where every row has settled to the
 * same split if there is one. Averaging with "stay put" first changes no share and stops two regimes
 * that always swap from alternating forever.
 */
function longRunShares(transition: Float64Array, count: number): number[] | null {
  let power = Float64Array.from(transition, (p, i) => (p + (i % (count + 1) === 0 ? 1 : 0)) / 2);
  for (let step = 0; step < 60; step++) {
    const squared = new Float64Array(count * count);
    for (let from = 0; from < count; from++) {
      let rowTotal = 0;
      for (let to = 0; to < count; to++) {
        let total = 0;
        for (let via = 0; via < count; via++) {
          total += power[from * count + via]! * power[via * count + to]!;
        }
        squared[from * count + to] = total;
        rowTotal += total;
      }
      for (let to = 0; to < count; to++) squared[from * count + to]! /= rowTotal;
    }
    power = squared;
  }
  for (let from = 1; from < count; from++) {
    for (let to = 0; to < count; to++) {
      if (Math.abs(power[from * count + to]! - power[to]!) > 1e-9) return null;
    }
  }
  return Array.from(power.subarray(0, count));
}

function validateReturns(functionName: string, returns: number[]): void {
  requireArgumentArray(functionName, 'returns', returns);
  for (let i = 0; i < returns.length; i++) ensureFinite(returns[i]!, `returns[${i}]`, functionName);
}

/**
 * Find calm and volatile regimes in a return series.
 *
 * Returns are treated as draws from a few normal distributions, with a fixed probability of moving
 * from one to another each period. The fit finds the means, variances and moving probabilities that
 * make the returns most likely. It always returns as many regimes as you ask for, so compare the two
 * `BayesianInformationCriterion` fields: a warning says when one distribution explains the returns
 * as well.
 *
 * The fit uses the whole series. For a backtest, fit on earlier data and classify later returns with
 * {@link marketRegimeProbabilities}. Most fits take milliseconds. Ten thousand returns with no regimes
 * in them can take several seconds.
 *
 * @example
 * ```ts
 * import { fitMarketRegimes, marketRegimeProbabilities } from '@insiderfinance/totalfinance/volatility';
 *
 * const fit = fitMarketRegimes(dailyReturns);
 * fit.regimes[0].annualizedVolatility; // the calm regime, such as 0.11
 * fit.regimes[1].expectedDurationPeriods; // how long a volatile spell lasts, such as 24 days
 *
 * const now = marketRegimeProbabilities({ fit, returns: dailyReturns });
 * now.filteredProbabilities.at(-1); // [0.07, 0.93]: almost certainly volatile today
 * ```
 */
export function fitMarketRegimes(
  returns: number[],
  options: MarketRegimeFitOptions = {},
): MarketRegimeFit {
  const functionName = 'fitMarketRegimes';
  requireArgumentArray(functionName, 'returns', returns);
  validateClosedRequest(functionName, options, FIT_OPTIONS_SPEC, {
    argumentName: 'options',
    exampleCall: FIT_EXAMPLE,
  });
  const regimeCount = options.regimeCount ?? 2;
  if (!Number.isSafeInteger(regimeCount) || regimeCount < 2 || regimeCount > MAX_REGIME_COUNT) {
    throw new InputError(
      `${functionName}: regimeCount must be 2, 3 or ${MAX_REGIME_COUNT}; got ${regimeCount}.`,
      { code: ErrorCode.InputOutOfRange, context: { field: 'regimeCount', value: regimeCount } },
    );
  }
  const periodsPerYear = options.periodsPerYear ?? 252;
  ensurePositive(periodsPerYear, 'periodsPerYear', functionName);
  const seed = options.seed ?? DEFAULT_SEED;
  const minimum = MIN_RETURNS_PER_REGIME * regimeCount;
  if (returns.length < minimum) {
    throw new InputError(
      `${functionName}: needs at least ${minimum} returns to fit ${regimeCount} regimes, got ${returns.length}.`,
      { code: ErrorCode.InputOutOfRange, context: { length: returns.length, minimum } },
    );
  }
  validateReturns(functionName, returns);

  const observations = returns.length;
  const average = returns.reduce((sum, r) => sum + r, 0) / observations;
  const variance = returns.reduce((sum, r) => sum + (r - average) ** 2, 0) / observations;
  if (returns.every((r) => r === returns[0]) || !(variance > 0) || !Number.isFinite(variance)) {
    throw new InputError(
      `${functionName}: returns must vary, and their squares must fit in a double. Their variance is ${variance}, so there are no regimes to separate.`,
      { code: ErrorCode.InputOutOfRange, context: { field: 'returns', variance } },
    );
  }

  const varianceFloor = variance * VARIANCE_FLOOR_SHARE;
  const workspace = createWorkspace(observations, regimeCount);
  const searches = startingModels(returns, { regimeCount, average, variance, seed }).map(
    (model): RegimeSearch => ({ model, logLikelihood: -Infinity, converged: false, iterations: 0 }),
  );
  for (const search of searches) {
    improve(returns, search, { limit: SCREENING_ITERATIONS, varianceFloor, workspace });
  }
  const byLikelihood = (a: RegimeSearch, b: RegimeSearch): number =>
    b.logLikelihood - a.logLikelihood;
  const finalists = searches.sort(byLikelihood).slice(0, FINALIST_COUNT);
  for (const search of finalists) {
    const limit = MAXIMUM_ITERATIONS - search.iterations;
    improve(returns, search, { limit, varianceFloor, workspace });
  }
  const { model, logLikelihood, converged, iterations } = finalists.sort(byLikelihood)[0]!;

  // By distance from the overall average, not variance alone: a regime that is one crash day has almost
  // no variance, and it is not the calm one.
  const typicalMove = (k: number): number => model.variances[k]! + (model.means[k]! - average) ** 2;
  const order = Array.from({ length: regimeCount }, (_, k) => k).sort(
    (a, b) => typicalMove(a) - typicalMove(b) || model.means[a]! - model.means[b]!,
  );
  const transitionMatrix = order.map((from) =>
    order.map((to) => model.transition[from * regimeCount + to]!),
  );
  const shares = longRunShares(Float64Array.from(transitionMatrix.flat()), regimeCount);
  const regimes = order.map((k, position): MarketRegime => {
    // Added up rather than taken as 1 − stay, which loses digits for a regime that rarely ends.
    const leave = transitionMatrix[position]!.reduce(
      (sum, p, to) => (to === position ? sum : sum + p),
      0,
    );
    return {
      meanReturn: model.means[k]!,
      variance: model.variances[k]!,
      annualizedVolatility: Math.sqrt(model.variances[k]! * periodsPerYear),
      longRunShare: shares === null ? null : shares[position]!,
      expectedDurationPeriods: leave > 0 && Number.isFinite(1 / leave) ? 1 / leave : null,
    };
  });

  const score = (likelihood: number, parameterCount: number): number =>
    parameterCount * Math.log(observations) - 2 * likelihood;
  // A mean, a variance and count − 1 free moving probabilities each, and count − 1 to start from.
  const bayesianInformationCriterion = score(
    logLikelihood,
    regimeCount * (regimeCount + 1) + regimeCount - 1,
  );
  const singleRegimeBayesianInformationCriterion = score(
    -0.5 * observations * (Math.log(2 * Math.PI * variance) + 1),
    2,
  );

  const warnings: QuantWarning[] = [];
  const suspicious = suspiciousReturnsWarning(returns);
  if (suspicious !== undefined) warnings.push(suspicious);
  if (!converged) {
    warnings.push(
      warning(
        WarningCode.VolatilityCalibrationNotConverged,
        `${functionName}: the search was still improving after ${MAXIMUM_ITERATIONS.toLocaleString('en-US')} iterations. The result is the best point found. Try fewer regimes or more returns.`,
        'warn',
        { iterations },
      ),
    );
  }
  if (bayesianInformationCriterion >= singleRegimeBayesianInformationCriterion) {
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${functionName}: one normal distribution explains these returns as well as ${regimeCount} regimes do, after charging for the extra parameters. Do not rely on the regimes.`,
        'warn',
        { bayesianInformationCriterion, singleRegimeBayesianInformationCriterion },
      ),
    );
  }
  if (regimes.some((regime) => regime.variance <= varianceFloor)) {
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${functionName}: a regime settled on one extreme return or a few almost identical ones, so its variance was held at its floor of ${varianceFloor}. It is not a market state. Look for a price jump, a bad price or days with no trading, and fit again without them.`,
        'warn',
        { varianceFloor },
      ),
    );
  }
  if (regimes.some(({ expectedDurationPeriods: stay }) => stay === null || stay > observations)) {
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${functionName}: these returns never show one of the regimes ending. How long it lasts and the long-run shares are unknown, and later returns will be slow to move out of it. Fit returns that include the end of the spell.`,
        'warn',
        { observations },
      ),
    );
  }

  return requireRepresentableResult(functionName, {
    regimes,
    transitionMatrix,
    initialProbabilities: order.map((k) => model.initial[k]!),
    logLikelihood,
    bayesianInformationCriterion,
    singleRegimeBayesianInformationCriterion,
    converged,
    iterations,
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      regimeCount,
      observations,
      periodsPerYear,
      seed,
      distribution: 'normal' as const,
      varianceFloor,
    },
    diagnostics: { warnings },
  });
}

/** Refuse a row that is not one probability per regime adding to 1. */
function ensureProbabilities(functionName: string, field: string, row: number[], count: number) {
  requireArgumentArray(functionName, field, row);
  let total = 0;
  for (const probability of row) total += probability >= 0 ? probability : Number.NaN;
  if (row.length === count && Math.abs(total - 1) <= PROBABILITY_SUM_TOLERANCE) return;
  throw new InputError(
    `${functionName}: ${field} must be ${count} probabilities that add to 1, one per regime.`,
    { code: ErrorCode.InputOutOfRange, context: { field, length: row.length, count } },
  );
}

/**
 * How likely each regime was at each return, and in the next period.
 *
 * `filteredProbabilities` uses returns up to each period, so it is the one to trade or backtest on. Two
 * things keep it honest: fit on earlier data, and act on a row from the next period, because it includes
 * that period's own return. `smoothedProbabilities` also uses later returns, which labels history better
 * and would leak the future into a backtest.
 *
 * @example
 * ```ts
 * import { fitMarketRegimes, marketRegimeProbabilities } from '@insiderfinance/totalfinance/volatility';
 *
 * const fit = fitMarketRegimes(returnsThrough2024);
 * const { filteredProbabilities } = marketRegimeProbabilities({ fit, returns: returnsIn2025 });
 * const volatile = filteredProbabilities.map((row) => row[1] > 0.5);
 * ```
 */
export function marketRegimeProbabilities(
  input: MarketRegimeProbabilitiesInput,
): MarketRegimeProbabilities {
  const functionName = 'marketRegimeProbabilities';
  validateClosedRequest(functionName, input, PROBABILITIES_SPEC, {
    exampleCall: PROBABILITIES_EXAMPLE,
  });
  const { fit, returns } = input;
  validateReturns(functionName, returns);
  const count = fit.regimes.length;
  if (count < 1 || returns.length < 1) {
    throw new InputError(
      `${functionName}: needs at least one regime and one return; got ${count} and ${returns.length}.`,
      { code: ErrorCode.InputOutOfRange, context: { regimes: count, returns: returns.length } },
    );
  }
  fit.regimes.forEach((regime, k) => {
    requireArgumentObject(functionName, `fit.regimes[${k}]`, regime);
    ensureFinite(regime.meanReturn, `fit.regimes[${k}].meanReturn`, functionName);
    ensurePositive(regime.variance, `fit.regimes[${k}].variance`, functionName);
  });
  if (fit.transitionMatrix.length !== count) {
    throw new InputError(
      `${functionName}: fit.transitionMatrix must have ${count} rows, one per regime; got ${fit.transitionMatrix.length}.`,
      { code: ErrorCode.InputOutOfRange, context: { field: 'fit.transitionMatrix', count } },
    );
  }
  fit.transitionMatrix.forEach((row, k) =>
    ensureProbabilities(functionName, `fit.transitionMatrix[${k}]`, row, count),
  );
  const transition = Float64Array.from(fit.transitionMatrix.flat());
  const initialProbabilities = input.initialProbabilities ?? longRunShares(transition, count);
  if (initialProbabilities === null) {
    throw new InputError(
      `${functionName}: this fit has no single long-run split between its regimes, so pass initialProbabilities.`,
      { code: ErrorCode.InputMissingField, context: { field: 'initialProbabilities' } },
    );
  }
  ensureProbabilities(functionName, 'initialProbabilities', initialProbabilities, count);

  const model: RegimeModel = {
    means: Float64Array.from(fit.regimes, (regime) => regime.meanReturn),
    variances: Float64Array.from(fit.regimes, (regime) => regime.variance),
    transition,
    initial: Float64Array.from(initialProbabilities),
  };
  const workspace = createWorkspace(returns.length, count);
  const logLikelihood = filterRegimes(returns, model, workspace);
  smoothRegimes(model, workspace);
  const rows = (flat: Float64Array): number[][] =>
    returns.map((_, t) => Array.from(flat.subarray(t * count, (t + 1) * count)));
  const filteredProbabilities = rows(workspace.filtered);

  const latest = filteredProbabilities.at(-1)!;
  const nextProbabilities = latest.map((_, to) =>
    latest.reduce((sum, p, from) => sum + p * transition[from * count + to]!, 0),
  );
  const nextMean = nextProbabilities.reduce((sum, p, k) => sum + p * model.means[k]!, 0);
  // Variance within the regimes plus the spread between their means.
  const nextVariance = nextProbabilities.reduce(
    (sum, p, k) => sum + p * (model.variances[k]! + (model.means[k]! - nextMean) ** 2),
    0,
  );

  const suspicious = suspiciousReturnsWarning(returns);
  return requireRepresentableResult(functionName, {
    filteredProbabilities,
    smoothedProbabilities: rows(workspace.smoothed),
    nextProbabilities,
    nextVariance,
    logLikelihood,
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      initialProbabilities: [...initialProbabilities],
    },
    diagnostics: { warnings: suspicious === undefined ? [] : [suspicious] },
  });
}
