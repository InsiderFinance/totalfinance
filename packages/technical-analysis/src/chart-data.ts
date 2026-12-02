import {
  assertFiniteValue,
  CONVENTIONS_VERSION,
  ensureKnownKeys,
  requireArgumentObject,
  type QuantWarning,
  ErrorCode,
  InputError,
  requireFiniteFields,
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

export function requireChartBars(bars: readonly TimeBar[], name: string): void {
  requireBars(bars, name);
  let secondsLike = bars.length > 0;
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
    secondsLike &&= bar.timestampMs >= SECONDS_LIKE_MIN && bar.timestampMs < SECONDS_LIKE_MAX;
  }
  if (secondsLike)
    throw new InputError(
      `${name}: bars[].timestampMs look like Unix seconds (bars[0].timestampMs is ${bars[0]!.timestampMs}, which as milliseconds is ${new Date(bars[0]!.timestampMs).toISOString()}). Timestamps are Unix milliseconds — multiply seconds by 1000.`,
      {
        code: ErrorCode.InputOutOfRange,
        context: { field: 'timestampMs', first: bars[0]!.timestampMs, unit: 'milliseconds' },
      },
    );
}

/** Shared validation and result conventions for timestamped chart reports. */
export function validateChartInput(
  name: string,
  input: { bars: readonly TimeBar[] },
  keys: readonly string[],
): void {
  requireArgumentObject(name, 'input', input);
  ensureKnownKeys(name, 'input', input, ['bars', ...keys]);
  requireChartBars(input.bars, name);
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
): ChartStudyReport<V, A> {
  const result = {
    value,
    assumptions: { ...assumptions, conventionsVersion: CONVENTIONS_VERSION },
    diagnostics: { warnings: [] },
  };
  assertFiniteValue(name, result);
  return result;
}
