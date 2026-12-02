import type { RegisteredIndicator } from './registry.js';

/**
 * Parameters that make an external name compute the quantity its library computes.
 *
 * A qualified vendor name is a promise: `taapi:bbw` must report TAAPI's percentage, and
 * `taapi:stoch` TAAPI's slow stochastic, not the SDK's fraction and fast stochastic. Resolving a
 * name listed here returns its indicator with these parameters merged under the caller's. Keys are
 * lowercase, because name resolution is case-insensitive. A bare name that is also a canonical
 * TotalFinance name (`mama`) always means the SDK's own default and is never bound.
 *
 * Plain data, so alias resolution can bind without importing the vendor catalog.
 */
export const EXTERNAL_PARAMETER_BINDINGS: Readonly<
  Record<string, Readonly<Record<string, unknown>>>
> = {
  // TAAPI. Each value is the default on the vendor's indicator page (December 1, 2026), or the
  // unit or formula choice its documented calculation needs.
  'taapi:apo': { movingAverageType: 'sma' },
  'taapi:avgdev': { period: 14 },
  'taapi:bbw': { period: 20, unit: 'percent' },
  'taapi:beta': { period: 5 },
  'taapi:correl': { period: 30 },
  'taapi:dema': { period: 30 },
  'taapi:ema': { period: 30 },
  'taapi:eom': { period: 14, scale: 10_000 },
  'taapi:fosc': { forecastOrigin: 'priorBar' },
  'taapi:kama': { period: 30 },
  'taapi:linearreg': { period: 14 },
  'taapi:linearreg_angle': { period: 14 },
  'taapi:linearreg_intercept': { period: 14 },
  'taapi:linearreg_slope': { period: 14 },
  'taapi:ma': { period: 30 },
  'taapi:mama': { source: 'close' },
  'taapi:max': { period: 30 },
  'taapi:maxindex': { period: 30, indexBasis: 'position' },
  'taapi:md': { period: 14 },
  'taapi:midpoint': { period: 14 },
  'taapi:midprice': { period: 14 },
  'taapi:min': { period: 30 },
  'taapi:minindex': { period: 30, indexBasis: 'position' },
  'taapi:minmax': { period: 30 },
  'taapi:minmaxindex': { period: 30, indexBasis: 'position' },
  'taapi:ppo': { movingAverageType: 'sma' },
  'taapi:rvgi': { period: 10 },
  'taapi:sma': { period: 30 },
  'taapi:smma': { period: 7 },
  'taapi:stddev': { period: 5 },
  'taapi:stoch': { kPeriod: 14, dPeriod: 3, smoothK: 3 },
  'taapi:stochf': { kPeriod: 5, dPeriod: 3 },
  'taapi:stochrsi': { kPeriod: 5 },
  'taapi:sum': { period: 30 },
  'taapi:supertrend': { period: 7 },
  'taapi:t3': { period: 5 },
  'taapi:tema': { period: 30 },
  'taapi:trima': { period: 30 },
  'taapi:tsf': { period: 14 },
  'taapi:var': { period: 5 },
  'taapi:vosc': { average: 'sma' },
  'taapi:wma': { period: 30 },
  // TA-Lib returns the zero-based position of each extreme, with a 30-bar default window.
  maxindex: { period: 30, indexBasis: 'position' },
  minindex: { period: 30, indexBasis: 'position' },
  minmaxindex: { period: 30, indexBasis: 'position' },
};

/** The binding behind each bound registry view, recorded by alias resolution. */
const bindingsByEntry = new WeakMap<object, Readonly<Record<string, unknown>>>();

/** Record that `entry` is a bound view of its indicator. Called once per binding at module load. */
export function recordParameterBinding(
  entry: Readonly<RegisteredIndicator>,
  binding: Readonly<Record<string, unknown>>,
): void {
  bindingsByEntry.set(entry, binding);
}

/**
 * The parameters an external name binds over its indicator's defaults (`taapi:bbw` → percent
 * units), or `undefined` for a canonical name or an alias that computes the SDK default. Warmup
 * probes and discovery cards merge it over their canonical parameters.
 */
export function parameterBindingOf(
  entry: Readonly<RegisteredIndicator>,
): Readonly<Record<string, unknown>> | undefined {
  return bindingsByEntry.get(entry);
}
