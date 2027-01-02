/**
 * Interior-NaN policy for windowed (subtract-on-evict) accumulators — INTERNAL, not an entrypoint.
 *
 * A rolling indicator that keeps a running sum and subtracts the evicted sample is O(1) per bar, but
 * it has a latch: `sum += NaN` makes the sum NaN forever, and the later `sum -= NaN` never repairs it
 * (NaN − NaN is NaN). One missing print in a feed therefore poisoned every subsequent value of that
 * indicator for the rest of the series — silently, since the output still looked like a number-shaped
 * NaN rather than an error.
 *
 * The policy, which matches pandas' rolling semantics ("flows through, then recovers"):
 *
 *   1. the running sum only ever accumulates FINITE samples (a non-finite sample contributes 0), so
 *      the accumulator itself can never latch;
 *   2. a per-window count of the non-finite samples gates EMISSION — while the window still holds
 *      one, the indicator emits `NaN`;
 *   3. the bar the bad sample leaves the window, the count returns to zero and the indicator resumes
 *      emitting the same values it would have produced had the sample never been seen.
 *
 * Indicators whose state is a RECURSION (KAMA, VIDYA, VFI's smoothing EMA) additionally HOLD that
 * recursion while the window is dirty rather than feeding it a NaN — feeding it would latch the
 * filter forever, which is the same bug in a different shape. Their post-gap values are therefore
 * finite and correct going forward, but (unlike the pure-window indicators) not bit-identical to the
 * gap-free series, because the recursion legitimately saw fewer updates.
 *
 * ±Infinity is treated exactly like NaN: it latches a running sum just as permanently (`Inf − Inf`
 * is NaN) and no aligned output may leak an infinity.
 */

import type { BarInput, IndicatorInputKind } from './framework.js';

/** A sample that must never enter a running sum: `NaN` or `±Infinity`. */
export function isDirtySample(x: number): boolean {
  return !Number.isFinite(x);
}

/**
 * Wilder's directional movement: `move` if it is positive and the larger of the two, otherwise 0. A
 * missing high or low makes either argument non-finite, and then the answer is `NaN`, not "no move".
 */
export function directionalMove(move: number, opposite: number): number {
  return (move > opposite && move > 0 ? move : 0) + (move + opposite) * 0;
}

/**
 * `value`, or `NaN` when `basis` is not finite. Every comparison with `NaN` is false, so without this a
 * missing price reads as "nothing changed" and a trend, flag or stop keeps its last answer. `basis` is
 * what was compared: one number, or the sum of several.
 */
export function unlessMissing(value: number, basis: number): number {
  return Number.isFinite(basis) ? value : NaN;
}

/**
 * How many samples of a window are non-finite. Used to rebuild the emission gate from a restored
 * snapshot without adding a state key (JSON serializes `NaN` as `null`, which is non-finite too, so
 * a round-tripped dirty window stays dirty).
 */
export function dirtySamples(xs: ArrayLike<number>): number {
  let n = 0;
  for (let i = 0; i < xs.length; i++) if (!Number.isFinite(xs[i]!)) n++;
  return n;
}

/**
 * `dirtySamples` over parallel windows that are pushed and evicted TOGETHER (a paired/tripled
 * accumulator such as CMO's up/down or Vortex's VM+/VM−/TR): a row counts once when any of its
 * columns is non-finite, matching the single counter those streams maintain.
 */
export function dirtyRows(...windows: readonly ArrayLike<number>[]): number {
  const first = windows[0];
  if (first === undefined) return 0;
  let n = 0;
  for (let i = 0; i < first.length; i++) {
    if (windows.some((w) => !Number.isFinite(w[i]!))) n++;
  }
  return n;
}

/**
 * Is there no price in this input yet? An indicator starts at its first input that has one, as TA-Lib's
 * Python package does. Another indicator's output begins with `NaN` for its warmup, and that is not a
 * gap in the prices.
 *
 * A bar has no price when its high, low and close are all `NaN`. One with only some of them is a damaged
 * bar, which the batch call refuses by name. A pair always counts as started, because `divergence` reads
 * the price while its indicator is still warming up.
 */
export function isMissingInput(input: unknown, inputs: IndicatorInputKind | undefined): boolean {
  if (inputs === 'pair') return false;
  if (inputs === 'bars') {
    const { high, low, close } = Object(input) as BarInput;
    return [high, low, close].every(Number.isNaN);
  }
  const value = input ?? NaN;
  return typeof value === 'number' && !Number.isFinite(value);
}

const skipCounters = new WeakMap<object, () => void>();

/**
 * Tell a stream about the bars that were skipped before the first price. For one whose parameters name a
 * bar by its position, such as `anchoredVwap`'s `anchor`. Kept here, not as a method, because the stream
 * classes are public.
 */
export function onSkippedBar(stream: object, count: () => void): void {
  skipCounters.set(stream, count);
}

export function skipBar(stream: object): void {
  skipCounters.get(stream)?.();
}
