import {
  assertFiniteValue,
  CONVENTIONS_VERSION,
  ensureKnownKeys,
  requireArgumentObject,
  type QuantWarning,
  ErrorCode,
  InputError,
  requireFiniteFields,
  warning,
  WarningCode,
} from '@totalfinance/core';
import type { TimeBar } from './resample.js';
import { requireBars } from './validate.js';

export interface ChartInstant {
  index: number;
  timestampMs: number;
}

export function instant(bars: readonly TimeBar[], index: number): ChartInstant {
  return { index, timestampMs: bars[index]!.timestampMs };
}

/** Unix seconds for 1973–2286 fall here; as milliseconds they would all be January–April 1970. */
const SECONDS_LIKE_MIN = 1e8;
const SECONDS_LIKE_MAX = 1e10;

/**
 * A warning when every time in a column looks like Unix seconds rather than milliseconds. Valid
 * milliseconds from January to April 1970 look the same, so this never refuses the input.
 */
export function unixSecondsWarnings(
  name: string,
  field: string,
  times: readonly number[],
): QuantWarning[] {
  if (times.length === 0 || !times.every((t) => t >= SECONDS_LIKE_MIN && t < SECONDS_LIKE_MAX))
    return [];
  return [
    warning(
      WarningCode.SuspiciousTime,
      `${name}: every ${field} falls between January 2 and April 26, 1970 as Unix milliseconds, which is what Unix seconds look like. If they are seconds, multiply them by 1000; if they really are early-1970 milliseconds, ignore this warning.`,
      'warn',
      { field, first: times[0]! },
    ),
  ];
}

/**
 * Validate chart bars: finite fields and strictly increasing integer millisecond times. Returns a
 * warning when the times look like Unix seconds.
 */
export function requireChartBars(bars: readonly TimeBar[], name: string): QuantWarning[] {
  requireBars(bars, name);
  for (let index = 0; index < bars.length; index++) {
    const bar = bars[index]!;
    requireFiniteFields(name, bar, ['open', 'timestampMs'], {
      exampleCall: name + '({ bars })',
      path: 'bars[' + index + ']',
    });
    if (
      !Number.isSafeInteger(bar.timestampMs) ||
      (index > 0 && bar.timestampMs <= bars[index - 1]!.timestampMs)
    )
      throw new InputError(
        `${name}: bars[${index}].timestampMs must be an integer epoch millisecond in strictly increasing order.`,
        { code: ErrorCode.InputOutOfRange, context: { index } },
      );
  }
  return unixSecondsWarnings(
    name,
    'bars[].timestampMs',
    Array.from(bars, (bar) => bar.timestampMs),
  );
}

/** Shared validation and result conventions for timestamped chart reports. */
export function validateChartInput(
  name: string,
  input: { bars: readonly TimeBar[] },
  keys: readonly string[],
): QuantWarning[] {
  requireArgumentObject(name, 'input', input);
  ensureKnownKeys(name, 'input', input, ['bars', ...keys]);
  return requireChartBars(input.bars, name);
}

export interface ChartStudyReport<Value, Assumptions> {
  value: Value;
  assumptions: Assumptions & { conventionsVersion: string };
  diagnostics: { warnings: QuantWarning[] };
}
export function chartStudyReport<V, A extends object>(
  name: string,
  value: V,
  assumptions: A,
  warnings: readonly QuantWarning[] = [],
): ChartStudyReport<V, A> {
  const result = {
    value,
    assumptions: { ...assumptions, conventionsVersion: CONVENTIONS_VERSION },
    diagnostics: { warnings: [...warnings] },
  };
  assertFiniteValue(name, result);
  return result;
}
