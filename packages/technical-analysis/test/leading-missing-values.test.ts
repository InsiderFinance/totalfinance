/**
 * An indicator starts at its first price. The `NaN` values before it, such as the warmup of another
 * indicator, are warmup. Measured over the whole registry: results on a series with missing values in
 * front are the results on the same series without them, moved along.
 */

import { describe, expect, it } from 'vitest';
import * as ta from '@totalfinance/technical-analysis';
import { InputError } from '@totalfinance/core';
import { indicatorWarmups } from '@totalfinance/technical-analysis/warmup';
import type { BarInput, Indicator } from '@totalfinance/technical-analysis';

type AnyIndicator = Indicator<Record<string, unknown>, unknown, unknown>;

const LEAD = 14;
const closes = Array.from({ length: 300 }, (_, i) => 100 + 5 * Math.sin(i / 3) + Math.cos(i * 1.7));
const bars: BarInput[] = closes.map((close, i) => ({
  open: closes[i - 1] ?? close,
  high: Math.max(close, closes[i - 1] ?? close) + 0.3 + 0.2 * Math.abs(Math.sin(i)),
  low: Math.min(close, closes[i - 1] ?? close) - 0.3 - 0.2 * Math.abs(Math.cos(i)),
  close,
  volume: 1_000 + ((i * 37) % 400),
  buyVolume: 400 + ((i * 13) % 90),
  sellVolume: 300 + ((i * 17) % 90),
}));
const noPrice: BarInput = { open: NaN, high: NaN, low: NaN, close: NaN, volume: 0 };

const parameters = new Map(indicatorWarmups().map((entry) => [entry.name, entry.parameters]));
const registered = (inputs: 'series' | 'bars') =>
  ta
    .listIndicators()
    .filter((entry) => entry.inputs === inputs)
    .map(({ name, indicator }) => ({
      name,
      indicator: indicator as AnyIndicator,
      parameters: parameters.get(name) ?? {},
    }));

/** All points of a stream, which is saved and restored after each of the given inputs. */
function streamed(
  indicator: AnyIndicator,
  options: { parameters: Record<string, unknown>; series: readonly unknown[]; saveAfter: number[] },
): unknown[] {
  let stream = indicator.stream(options.parameters);
  return options.series.map((element, i) => {
    const point = stream.next(element);
    if (options.saveAfter.includes(i)) {
      stream = indicator.fromJSON(JSON.parse(JSON.stringify(stream.toJSON())));
    }
    return point;
  });
}

function expectSameAsTrimmed(
  { indicator, parameters }: { indicator: AnyIndicator; parameters: Record<string, unknown> },
  series: { missing: unknown; prices: readonly unknown[] },
): void {
  const { missing, prices } = series;
  const led = [...new Array<unknown>(LEAD).fill(missing), ...prices];
  const trimmed = indicator.explain(prices, parameters);

  expect(indicator(led, parameters).slice(LEAD)).toEqual(trimmed.value);
  expect(indicator(led, parameters)).toHaveLength(led.length);
  expect(indicator.explain(led, parameters).diagnostics.warmup).toBe(
    LEAD + trimmed.diagnostics.warmup,
  );

  const points = streamed(indicator, { parameters, series: prices, saveAfter: [] });
  for (const saveAfter of [[], [3], [LEAD - 1], [LEAD], [3, LEAD + 60]]) {
    const ledPoints = streamed(indicator, { parameters, series: led, saveAfter });
    expect(ledPoints.slice(0, LEAD)).toEqual(new Array(LEAD).fill(null));
    expect(ledPoints.slice(LEAD)).toEqual(points);
  }
}

describe('missing values before the first price', () => {
  const series = registered('series');
  it('covers every registered indicator that takes a number series', () => {
    expect(series.length).toBeGreaterThanOrEqual(150);
  });

  it.each(series)('$name: same results as without them', (entry) => {
    expectSameAsTrimmed(entry, { missing: NaN, prices: closes });
  });

  it.each([
    ['null', null],
    ['undefined', undefined],
    ['Infinity', Infinity],
  ])('treats %s as missing too', (_, missing) => {
    const indicator = ta.rsi as unknown as AnyIndicator;
    expectSameAsTrimmed({ indicator, parameters: {} }, { missing, prices: closes });
  });

  // `sessionVwap` restarts at fixed bar numbers, so bars with no price still count for it.
  const barIndicators = registered('bars').filter(({ name }) => name !== 'sessionVwap');
  it.each(barIndicators)('$name: same results as without the bars that have no price', (entry) => {
    expectSameAsTrimmed(entry, { missing: noPrice, prices: bars });
  });

  it('is all warmup when no price ever arrives', () => {
    const { value, diagnostics } = ta.rsi.explain([NaN, NaN, NaN]);
    expect(value).toEqual([NaN, NaN, NaN]);
    expect(diagnostics.warmup).toBe(3);
    expect(ta.rsi([])).toEqual([]);
  });
});

describe('one indicator fed into another', () => {
  const from = (series: readonly number[]) => series.slice(series.findIndex(Number.isFinite));
  const finite = (series: readonly number[]) => series.filter(Number.isFinite).length;
  const prices = closes.slice(0, 80);
  const rsi = ta.rsi(prices, { period: 14 });
  const ema = ta.ema(prices, { period: 9 });

  it.each([
    ['ema of rsi', rsi, (x: number[]) => ta.ema(x, { period: 9 }), 58],
    ['rma of rsi', rsi, (x: number[]) => ta.rma(x, { period: 9 }), 58],
    ['sma of rsi', rsi, (x: number[]) => ta.sma(x, { period: 9 }), 58],
    ['rsi of ema', ema, (x: number[]) => ta.rsi(x, { period: 14 }), 58],
  ])('%s equals the same indicator on the trimmed series', (_, inner, outer, count) => {
    const chained = outer(inner);
    expect(chained).toHaveLength(80);
    expect(finite(chained)).toBe(count);
    expect(chained.slice(-count)).toEqual(outer(from(inner)).slice(-count));
  });

  it('works live, where the first indicator returns null until it is warm', () => {
    const inner = ta.rsi.stream({ period: 14 });
    const outer = ta.ema.stream({ period: 9 });
    const live = prices.map((price) => outer.next(inner.next(price) ?? NaN));
    expect(finite(live.map((value) => value ?? NaN))).toBe(58);
    expect(live.map((value) => value ?? NaN)).toEqual(ta.ema(rsi, { period: 9 }));
  });

  it('keeps a later gap a gap', () => {
    const gapped = ta.rsi(
      prices.map((price, i) => (i === 50 ? NaN : price)),
      { period: 14 },
    );
    const chained = ta.ema(gapped, { period: 9 });
    expect(finite(chained)).toBe(28);
    expect(chained.slice(22, 50)).toEqual(ta.ema(rsi, { period: 9 }).slice(22, 50));
    expect(chained.slice(50).every(Number.isNaN)).toBe(true);
  });
});

describe('a stream that waits for its first price', () => {
  it('peeks at null for a missing value, and at the first price as if it were first', () => {
    const stream = ta.obv.stream({ talib: true });
    stream.next(noPrice);
    expect(stream.peek(noPrice)).toBeNull();
    expect(stream.peek(bars[0]!)).toBe(bars[0]!.volume);
    expect(stream.next(bars[0]!)).toBe(bars[0]!.volume);
  });
});

describe('bars before the first price', () => {
  it('count for a peek that follows another peek', () => {
    const stream = ta.anchoredVwap.stream({ anchor: 1 });
    expect(stream.peek(bars[0]!)).toBeNull();
    stream.next(noPrice);
    const point = stream.peek(bars[0]!);
    expect(point).not.toBeNull();
    expect(stream.next(bars[0]!)).toBe(point);
  });

  const led = [noPrice, noPrice, ...bars];

  it('count for the indicators that name a bar by its position', () => {
    const anchored = ta.anchoredVwap(led, { anchor: 10 });
    expect(anchored.slice(0, 10).every(Number.isNaN)).toBe(true);
    expect(anchored.slice(10)).toEqual(ta.anchoredVwap(bars, { anchor: 8 }).slice(8));
    const session = ta.sessionVwap(led, { resetEvery: 20 });
    expect(session.slice(20)).toEqual(ta.sessionVwap(bars.slice(18), { resetEvery: 20 }));

    const stream = ta.anchoredVwap.stream({ anchor: 10 });
    expect(led.map((bar) => stream.next(bar) ?? NaN)).toEqual(anchored);
  });

  it.each(['high', 'low', 'close'] as const)(
    'are refused by number when only the %s is missing',
    (field) => {
      const damaged = [noPrice, { ...bars[0]!, [field]: NaN }, ...bars.slice(1)];
      expect(() => ta.atr(damaged)).toThrow(InputError);
      expect(() => ta.atr(damaged)).toThrow(`bars[1].${field} must be a finite number`);
    },
  );
});
