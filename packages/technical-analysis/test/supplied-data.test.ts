import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { NYSE } from '@totalfinance/calendars';
import { InputError } from '@totalfinance/core';
import * as ta from '@totalfinance/technical-analysis';

const hour = 3600000,
  day = 24 * hour;
const base = Date.UTC(2026, 0, 5);
function candles(prices: readonly number[], step = hour): ta.TimeBar[] {
  return prices.map((close, i) => ({
    open: close,
    close,
    high: close + 1,
    low: close - 1,
    timestampMs: base + i * step,
    volume: 20,
  }));
}
describe('supplied-data technical studies', () => {
  it('calculates the registered math transforms with explicit ties, signs and angle units', () => {
    expect(ta.abs([-3, 0, 2], {})).toEqual([3, 0, 2]);
    expect(ta.round([-1.5, 1.5], {})).toEqual([-1, 2]);
    expect(ta.trunc([-2.7, 2.7], {})).toEqual([-2, 2]);
    expect(ta.degreesToRadians([180], {})).toEqual([Math.PI]);
    expect(ta.radiansToDegrees([Math.PI / 2], {})).toEqual([90]);
    // Ten small-bodied bars set the long-body threshold, as for TA-Lib's beltHold.
    const quiet = Array.from({ length: 10 }, () => ({
      open: 100,
      high: 101,
      low: 99,
      close: 100.5,
    }));
    const marubozu = (bar: { open: number; high: number; low: number; close: number }) =>
      ta.openingMarubozu([...quiet, bar], {}).at(-1);
    expect(marubozu({ open: 100, low: 100, high: 105, close: 104 })).toBe(100);
    expect(marubozu({ open: 105, high: 105, low: 100, close: 101 })).toBe(-100);
    // An inverted hammer opens at its low but has almost no body: not a marubozu.
    expect(marubozu({ open: 100, low: 100, high: 105, close: 100.01 })).toBe(0);
    // A long body with any shadow at the open is a belt hold at most.
    expect(marubozu({ open: 100, low: 99.9, high: 105, close: 104 })).toBe(0);
  });
  it('distinguishes regression residuals, mean uncertainty, signed deviation and direction', () => {
    const ramp = [1, 2, 3, 4];
    expect(ta.regressionStandardError(ramp, { period: 4 }).at(-1)).toBe(0);
    expect(ta.standardError(ramp, { period: 4 }).at(-1)).toBeGreaterThan(0);
    // Fit [-1/3, 2/3, -1/3] residuals to an equally spaced three-observation window.
    for (const offset of [0, 1e12])
      expect(
        ta
          .regressionStandardError(
            [1, 3, 3].map((v) => offset + v),
            { period: 3 },
          )
          .at(-1),
      ).toBeCloseTo(Math.sqrt(2 / 3), 12);
    expect(ta.priceDeviationFromMean([1, 2, 6], { period: 3 }).at(-1)).toBe(3);
    const raw = JSON.parse(
      readFileSync(new URL('./golden/binance-btcusdt-2026-11-09.json', import.meta.url), 'utf8'),
    ) as { candles: number[][] };
    expect(
      ta
        .priceDirectionBalance(
          raw.candles.map((b) => b[3]!),
          { period: 5 },
        )
        .at(-1),
    ).toBe(-0.6);
    const stream = ta.priceDirectionBalance.stream({ period: 2 });
    for (const p of [1, 3, 3]) stream.next(p);
    const restored = ta.priceDirectionBalance.fromJSON(JSON.parse(JSON.stringify(stream.toJSON())));
    expect(restored.peek(2)).toBe(-0.5);
    expect(restored.next(2)).toBe(stream.next(2));
    expect(ta.resolveIndicator('taapi:stderr')?.indicator).toBe(ta.regressionStandardError);
  });
  it('keeps a causal gap ledger, records the middle candle, fill rule and supplied threshold', () => {
    const bars = candles([100, 104, 108, 105, 102, 100]);
    const wick = ta.fairValueGapHistory({ bars }).value;
    expect(wick[2]!.created).toMatchObject({
      bottom: 101,
      top: 107,
      middle: { index: 1 },
      confirmedAt: { index: 2 },
    });
    expect(wick[4]!.filled.map((g) => g.confirmedAt.index)).toContain(2);
    expect(
      ta.fairValueGapHistory({ bars, fillMode: 'close' }).value[4]!.bullishCount,
    ).toBeGreaterThan(0);
    expect(ta.fairValueGapHistory({ bars, minimumGapPercent: 8 }).value[2]!.created).toBeNull();
    for (let i = 1; i <= bars.length; i++)
      expect(ta.fairValueGapHistory({ bars: bars.slice(0, i) }).value).toEqual(wick.slice(0, i));
  });
  it('reports regular and extended sessions without leaking later highs or assuming initial completeness', () => {
    const bars = candles([12, 10, 15, 11, 16, 17, 10]);
    const assignments = bars.map((_, i) => ({
      periodStartMs: i < 3 ? base : base + 3 * hour,
      phase: (
        [
          'premarket',
          'regular',
          'postmarket',
          'premarket',
          'regular',
          'regular',
          'postmarket',
        ] as const
      )[i]!,
    }));
    const result = ta.sessionRangeHistory({
      bars,
      calendar: { type: 'exchange', hours: 'regular', assignments },
    }).value;
    expect(result[3]).toMatchObject({
      previous: { open: 10, high: 11, low: 9 },
      premarket: { low: 10, high: 12 },
      current: null,
      brokeHigh: false,
    });
    expect(result[4]).toMatchObject({ current: { high: 17 }, brokeHigh: true, position: 'above' });
    expect(result[5]!.current!.high).toBe(18);
    expect(
      ta.sessionRangeHistory({
        bars,
        calendar: { type: 'exchange', hours: 'extended', assignments },
      }).value[3]!.previous!.high,
    ).toBe(16);
    const cut = candles([10, 12, 14], day).map((b) => ({
      ...b,
      timestampMs: b.timestampMs + hour,
    }));
    expect(
      ta
        .sessionRangeHistory({ bars: cut, calendar: { type: 'utc', period: 'day' } })
        .value.map((x) => x.previous?.close ?? null),
    ).toEqual([null, null, 12]);
  });
  it('uses New York wall time, holidays and shortened regular sessions across a DST change', () => {
    const stamps = [
      '2026-11-27T14:30:00Z',
      '2026-11-27T17:59:00Z',
      '2026-11-27T18:01:00Z',
      '2026-11-30T14:15:00Z',
      '2026-11-30T14:30:00Z',
    ];
    const bars = candles([10, 12, 50, 8, 14]).map((b, i) => ({
      ...b,
      timestampMs: Date.parse(stamps[i]!),
    }));
    const run = ta.sessionRangeHistory({
      bars,
      calendar: {
        type: 'usEquities',
        venue: NYSE,
        period: 'day',
        hours: 'regular',
        barIntervalMs: 60_000,
      },
      firstPeriodFromOpen: true,
    }).value;
    expect(run[3]).toMatchObject({
      periodStartMs: Date.parse('2026-11-30T05:00:00Z'),
      premarket: { low: 7, high: 9 },
      previous: { high: 13 },
      current: null,
    });
    expect(run[4]).toMatchObject({ current: { open: 14 }, brokeHigh: true });
    const summer = candles([10]).map((b) => ({
      ...b,
      timestampMs: Date.parse('2026-07-06T13:30:00Z'),
    }));
    expect(
      ta.sessionRangeHistory({
        bars: summer,
        calendar: {
          type: 'usEquities',
          venue: NYSE,
          period: 'week',
          hours: 'regular',
          barIntervalMs: 60_000,
        },
      }).value[0],
    ).toMatchObject({ periodStartMs: Date.parse('2026-07-06T04:00:00Z'), current: { open: 10 } });
  });
  it('calculates weighted volume shares and full/partial anchor resets', () => {
    const bars = candles([1, 2, 3]).map((b, i) => ({
      ...b,
      volume: [10, 90, 0][i]!,
      takerBuyVolume: [10, 9, 0][i]!,
    }));
    const split = ta.candleVolumeSplit({
      bars,
      method: 'taker',
      window: { period: 2, aggregation: 'sum' },
    }).value;
    expect(split[0]).toBeNull();
    expect(split[1]).toMatchObject({ totalVolume: 100, buyPercent: 19, sellPercent: 81 });
    expect(ta.candleVolumeSplit({ bars, method: 'taker' }).value[2]!.buyPercent).toBe(50);
    expect(
      ta
        .anchoredVolumeDelta({ bars, method: 'taker', anchor: 'none' })
        .value.map((x) => x.cumulativeDelta),
    ).toEqual([10, -62, -62]);
    const partial = bars.map((b, i) => ({ ...b, timestampMs: base + (23 + i) * hour }));
    expect(
      ta
        .anchoredVolumeDelta({ bars: partial, method: 'taker', anchor: 'day' })
        .value.map((x) => x.cumulativeDelta),
    ).toEqual([null, -72, -72]);
    const uneven = candles([1, 1, 1]).map((bar, i) => ({
      ...bar,
      volume: i === 0 ? 1e18 : 1,
      takerBuyVolume: i === 0 ? 1e18 : 1,
    }));
    expect(
      ta.candleVolumeSplit({
        bars: uneven,
        method: 'taker',
        window: { aggregation: 'sum', period: 2 },
      }).value[2],
    ).toMatchObject({ buyVolume: 2, totalVolume: 2 });
    const classified = bars.map((x) => ({
      ...x,
      buyVolume: x.takerBuyVolume,
      sellVolume: x.volume - x.takerBuyVolume,
    }));
    expect(
      ta.candleVolumeSplit({ bars: classified, method: 'classified' }).value[1]!.buyPercent,
    ).toBe(10);
    expect(() =>
      ta.candleVolumeSplit({ bars: [{ ...classified[0]!, sellVolume: 1 }], method: 'classified' }),
    ).toThrow(InputError);
    expect(
      ta.candleVolumeSplit({ bars: [{ ...bars[0]!, low: 1, high: 1 }], method: 'closeLocation' })
        .value[0]!.buyVolume,
    ).toBe(5);
  });
  it('selects chronological Fibonacci swings, most-touched horizontal lines and labeled pivots', () => {
    const bars = candles([10, 15, 11, 15, 12, 15, 13, 12]);
    expect(
      ta.fibonacciSwingRetracement({ bars, direction: 'up', levels: [0.5] }).value,
    ).toMatchObject({
      start: { index: 0, price: 9 },
      end: { index: 1, price: 16 },
      levels: [{ ratio: 0.5, price: 12.5 }],
    });
    expect(ta.clusteredPriceLines({ bars }).value).toEqual({ support: null, resistance: null });
    const separated = candles(
      Array.from({ length: 22 }, (_, i) => (i % 10 === 0 ? 105 : i + 20)),
    ).map((bar, i) => ({ ...bar, high: bar.high + i }));
    expect(
      ta.clusteredPriceLines({ bars: separated, toleranceFraction: 0 }).value.resistance,
    ).toMatchObject({
      price: 105,
      touches: [{ index: 0 }, { index: 10 }, { index: 20 }],
    });
    expect(
      ta.clusteredPriceLines({ bars: separated.slice(0, 20), toleranceFraction: 0 }).value,
    ).toMatchObject({
      support: { price: 105 },
      resistance: null,
    });
    expect(ta.priorSwingLevels({ bars, left: 1, right: 1 }).value.high).toMatchObject({
      price: 16,
      close: 15,
      index: 5,
      confirmedAt: { index: 6 },
    });
    const z = ta.zigzagStructure({ bars, deviation: 5 }).value;
    expect(z.at(-1)?.provisional).toBe(true);
    expect(z.every((p) => p.timestampMs === bars[p.index]!.timestampMs)).toBe(true);
  });
  it('requires independent confirmed touches on the same projected rail', () => {
    const bars = candles([13, 10, 16, 11, 17, 12, 19, 20]);
    const params = {
      bars,
      source: 'wick' as const,
      minimumTouches: 3,
      left: 1,
      right: 1,
      tolerance: { type: 'absolute' as const, priceDistance: 0 },
    };
    const support = ta.trendlineEvidence(params).value.find((x) => x.side === 'support');
    expect(support).toMatchObject({
      slopePerBar: 0.5,
      confirmedAt: { index: 6 },
      touches: [{ index: 1 }, { index: 3 }, { index: 5 }],
    });
    expect(
      ta
        .trendlineEvidence({ ...params, bars: bars.slice(0, 6) })
        .value.filter((x) => x.side === 'support'),
    ).toEqual([]);
  });
  it('confirms RSI pivots only after the right window, checks adjacent spacing and preserves all four classes', () => {
    const vals = Array.from(
      { length: 120 },
      (_, i) => 50 + Math.sin(i * 1.27) * 4 + Math.cos(i * 0.27) * 6 + Math.sin(i * 0.61) * 4,
    );
    const bars = candles(vals).map((b, i) => ({
      ...b,
      low: b.low - (i % 5) * 1.7,
      high: b.high + (i % 7) * 1.3,
    }));
    const params = { bars, left: 1, right: 2, minimumSpacing: 1, maximumSpacing: 50, period: 3 };
    const events = ta.rsiPivotDivergences(params).value;
    expect(new Set(events.map((e) => e.kind)).size).toBe(4);
    for (const e of events) {
      expect(e.confirmedAt.index).toBe(e.pivot.index + 2);
      expect(
        ta.rsiPivotDivergences({ ...params, bars: bars.slice(0, e.confirmedAt.index) }).value,
      ).not.toContainEqual(e);
    }
    expect(
      ta.rsiPivotDivergences({ ...params, minimumSpacing: 50, maximumSpacing: 50 }).value,
    ).toEqual([]);
  });
  it('validates time order, nested boundaries and empty inputs', () => {
    const bars = candles([2, 3]);
    expect(() => ta.fairValueGapHistory({ bars: bars.reverse() })).toThrow(InputError);
    const outOfRange = [{ ...bars[0]!, timestampMs: Number.MAX_SAFE_INTEGER, volume: 1 }];
    expect(() =>
      ta.sessionRangeHistory({ bars: outOfRange, calendar: { type: 'utc', period: 'day' } }),
    ).toThrow(/^sessionRangeHistory:/);
    expect(() =>
      ta.anchoredVolumeDelta({ bars: outOfRange, method: 'closeLocation', anchor: 'day' }),
    ).toThrow(/^anchoredVolumeDelta:/);
    expect(() =>
      ta.trendlineEvidence({ bars: [], tolerance: { type: 'atr', period: 0, multiple: 1 } }),
    ).toThrow(InputError);
    // @ts-expect-error A JavaScript caller can supply an explicit null.
    expect(() => ta.priorSwingLevels({ bars: [], left: null })).toThrow(InputError);
    expect(ta.fibonacciSwingRetracement({ bars: [] }).value).toBeNull();
    expect(() =>
      ta.sessionRangeHistory({
        bars: [bars[0]!],
        calendar: { type: 'exchange', hours: 'regular', assignments: [] },
      }),
    ).toThrow(InputError);
  });
});
