import { describe, expect, it } from 'vitest';
import { NYSE } from '@totalfinance/calendars';
import { ErrorCode, InputError } from '@totalfinance/core';
import * as ta from '@totalfinance/technical-analysis';

/** New York wall time in November 2026 (EST, UTC−5). */
const et = (day: number, hour: number, minute = 0): number =>
  Date.UTC(2026, 10, day, hour + 5, minute);
function sessionBars(day: number, from: number, to: number, price = 100) {
  const bars = [];
  for (let minute = from; minute < to; minute += 30)
    bars.push({
      timestampMs: et(day, Math.floor(minute / 60), minute % 60),
      open: price,
      high: price + 1,
      low: price - 1,
      close: price,
      volume: 10,
      takerBuyVolume: 7,
    });
  return bars;
}
function thrown(run: () => unknown): InputError {
  try {
    run();
  } catch (caught) {
    if (caught instanceof InputError) return caught;
    throw caught;
  }
  throw new Error('expected an InputError');
}

describe('named study bounds and missing values', () => {
  it('keeps SMI at +100 when the close is at the top of a one-ulp range', () => {
    const top = 1 + Number.EPSILON;
    expect(
      ta.stochasticMomentumIndex([{ high: top, low: 1, close: top }], {
        period: 1,
        smooth: 1,
        signal: 1,
      }),
    ).toEqual([{ smi: 100, signal: 100 }]);
  });
  it('emits a composite point only when every field exists, as NaN rows in batch and null in streams', () => {
    const ramp = [1, 2, 3, 7, 8].map((close) => ({ high: close + 1, low: close - 1, close }));
    const parameters = {
      jawPeriod: 2,
      teethPeriod: 2,
      lipsPeriod: 2,
      jawOffset: 2,
      teethOffset: 1,
      lipsOffset: 0,
    };
    // Lips exist from bar 1, teeth from bar 2, jaw from bar 3: the first point is bar 3.
    const batch = ta.williamsAlligator(ramp, parameters);
    expect(batch[1]).toEqual({ jaw: NaN, teeth: NaN, lips: NaN });
    expect(batch[2]).toEqual({ jaw: NaN, teeth: NaN, lips: NaN });
    expect(batch[3]).toEqual({ jaw: 1.5, teeth: 2.25, lips: 4.625 });
    const stream = ta.williamsAlligator.stream(parameters);
    expect(ramp.slice(0, 3).map((bar) => stream.next(bar))).toEqual([null, null, null]);
    expect(stream.peek(ramp[3]!)).toEqual(batch[3]);
    expect(ta.williamsAlligator.explain(ramp, parameters).diagnostics.warmup).toBe(3);
  });
  it('takes the price-direction default from its declared metadata', () => {
    // The last five changes are −, +, −, −, 0: (−1 + 1 − 1 − 1 + 0) / 5.
    const closes = [5, 4, 3, 4, 3, 2, 2];
    expect(ta.priceDirectionBalance(closes)).toEqual(
      ta.priceDirectionBalance(closes, { period: 5 }),
    );
    expect(ta.priceDirectionBalance(closes).at(-1)).toBe(-0.4);
  });
});

describe('volume source errors and classified tolerance', () => {
  const bars = sessionBars(25, 9 * 60 + 30, 11 * 60);
  it('names the bar and the alternatives when taker volume is missing', () => {
    const missing = bars.map((bar, i) =>
      i === 2 ? { ...bar, takerBuyVolume: undefined as unknown as number } : bar,
    );
    const error = thrown(() => ta.candleVolumeSplit({ bars: missing, method: 'taker' }));
    expect(error.code).toBe(ErrorCode.InputMissingField);
    expect(error.message).toContain('bars[2].takerBuyVolume');
    expect(error.message).toContain("method: 'closeLocation'");
    expect(error.context).toMatchObject({ index: 2 });
    const excess = bars.map((bar, i) => (i === 1 ? { ...bar, takerBuyVolume: 11 } : bar));
    expect(thrown(() => ta.candleVolumeSplit({ bars: excess, method: 'taker' })).message).toContain(
      'bars[1].takerBuyVolume must be in [0, 10]',
    );
  });
  it('reports the residual and tolerance for an unbalanced classified bar', () => {
    const classified = bars.map((bar, i) => ({
      ...bar,
      buyVolume: 5,
      sellVolume: i === 2 ? 5.5 : 5,
    }));
    const error = thrown(() => ta.candleVolumeSplit({ bars: classified, method: 'classified' }));
    expect(error.message).toContain('bars[2]');
    expect(error.message).toContain('Residual 0.5 exceeds 1e-8');
    expect(error.context).toMatchObject({ index: 2, residual: 0.5, tolerance: 1e-8 });
  });
  it('accepts buy and sell volumes summed from 500 floating-point prints', () => {
    // Seed 1 leaves a 2.27e-13 residual, which a four-ulp tolerance (2.18e-13) would refuse.
    let state = 1;
    const next = () => (state = (state * 48271) % 2147483647) / 2147483647;
    let buyVolume = 0,
      sellVolume = 0,
      volume = 0;
    for (let i = 0; i < 500; i++) {
      const size = Math.round(next() * 1e5) / 1e5 + 1e-5;
      volume += size;
      if (next() < 0.5) buyVolume += size;
      else sellVolume += size;
    }
    expect(Math.abs(buyVolume + sellVolume - volume)).toBeGreaterThan(4 * Number.EPSILON * volume);
    const row = { ...bars[0]!, volume, buyVolume, sellVolume };
    const split = ta.candleVolumeSplit({ bars: [row], method: 'classified' }).value[0]!;
    expect(split.buyPercent).toBeCloseTo((100 * buyVolume) / volume, 9);
  });
});

describe('session-anchored cumulative delta', () => {
  const wednesday = sessionBars(25, 4 * 60, 20 * 60);
  const friday = sessionBars(27, 4 * 60, 17 * 60);
  const bars = [...wednesday, ...friday];
  const regular = {
    type: 'usEquities',
    venue: NYSE,
    period: 'day',
    hours: 'regular',
    barIntervalMs: 1_800_000,
  } as const;
  it('accumulates regular-hours delta only and restarts at each New York session', () => {
    const value = ta.anchoredVolumeDelta({ bars, method: 'taker', anchor: regular }).value;
    const at = (day: number, hour: number, minute = 0) =>
      value.find((p) => p.at.timestampMs === et(day, hour, minute))!;
    expect(at(25, 9, 0)).toMatchObject({ delta: 4, cumulativeDelta: null });
    expect(at(25, 9, 30).cumulativeDelta).toBe(4);
    expect(at(25, 15, 30).cumulativeDelta).toBe(4 * 13);
    expect(at(25, 16, 0).cumulativeDelta).toBeNull();
    // Friday is an early close: regular hours end at 13:00.
    expect(at(27, 12, 30).cumulativeDelta).toBe(4 * 7);
    expect(at(27, 13, 0).cumulativeDelta).toBeNull();
    expect(at(27, 9, 30).anchorStartMs).toBe(Date.UTC(2026, 10, 27, 5));
  });
  it('includes premarket and postmarket with extended hours', () => {
    const value = ta.anchoredVolumeDelta({
      bars: wednesday,
      method: 'taker',
      anchor: { ...regular, hours: 'extended' },
    }).value;
    expect(value[0]!.cumulativeDelta).toBe(4);
    expect(value.at(-1)!.cumulativeDelta).toBe(4 * wednesday.length);
  });
  it('withholds a partial first session until the next one', () => {
    const late = bars.filter((bar) => bar.timestampMs >= et(25, 10));
    const value = ta.anchoredVolumeDelta({ bars: late, method: 'taker', anchor: regular }).value;
    expect(value.filter((p) => p.at.timestampMs < et(26, 0)).map((p) => p.cumulativeDelta)).toEqual(
      value.filter((p) => p.at.timestampMs < et(26, 0)).map(() => null),
    );
    expect(value.find((p) => p.at.timestampMs === et(27, 9, 30))!.cumulativeDelta).toBe(4);
    expect(
      ta.anchoredVolumeDelta({
        bars: late,
        method: 'taker',
        anchor: regular,
        firstAnchorFromStart: true,
      }).value[0]!.cumulativeDelta,
    ).toBe(4);
  });
  it('accepts caller-supplied exchange assignments', () => {
    const two = wednesday.slice(0, 2);
    const value = ta.anchoredVolumeDelta({
      bars: two,
      method: 'taker',
      anchor: {
        type: 'exchange',
        hours: 'regular',
        assignments: [
          { periodStartMs: two[0]!.timestampMs, phase: 'premarket' },
          { periodStartMs: two[0]!.timestampMs, phase: 'regular' },
        ],
      },
    });
    expect(value.value.map((p) => p.cumulativeDelta)).toEqual([null, 4]);
    expect(value.assumptions).toMatchObject({ anchor: 'exchange', hours: 'regular' });
  });
});

describe('New York session completeness and early-close extended hours', () => {
  it('ends extended trading at 17:00 after a 13:00 early close', () => {
    const bars = [
      { timestampMs: et(27, 9, 30), open: 100, high: 100, low: 100, close: 100 },
      { timestampMs: et(27, 16, 59), open: 105, high: 105, low: 105, close: 105 },
      { timestampMs: et(27, 17, 1), open: 999, high: 999, low: 999, close: 999 },
    ];
    const value = ta.sessionRangeHistory({
      bars,
      calendar: {
        type: 'usEquities',
        venue: NYSE,
        period: 'day',
        hours: 'extended',
        barIntervalMs: 60_000,
      },
      firstPeriodFromOpen: true,
    }).value;
    expect(value.at(-1)!.current!.high).toBe(105);
  });
  it('treats a feed that starts before the open as a complete first session', () => {
    const wednesday = sessionBars(25, 4 * 60, 20 * 60, 100).map((bar, i) => ({
      ...bar,
      high: bar.high + i,
    }));
    const friday = sessionBars(27, 4 * 60, 17 * 60, 90);
    const regular = {
      type: 'usEquities',
      venue: NYSE,
      period: 'day',
      hours: 'regular',
      barIntervalMs: 1_800_000,
    } as const;
    const value = ta.sessionRangeHistory({
      bars: [...wednesday, ...friday],
      calendar: regular,
    }).value;
    const fridayOpen = value.find((p) => p.at.timestampMs === et(27, 9, 30))!;
    // Wednesday regular hours are bars 11 (09:30) to 23 (15:30): highs 101 + 11 … 101 + 23.
    expect(fridayOpen.previous).toMatchObject({ open: 100, high: 124, low: 99, close: 100 });
    const late = [...wednesday.slice(12), ...friday];
    expect(
      ta
        .sessionRangeHistory({ bars: late, calendar: regular })
        .value.find((p) => p.at.timestampMs === et(27, 9, 30))!.previous,
    ).toBeNull();
  });
  it('requires a weekly feed to start on the week’s first business day', () => {
    const regular = {
      type: 'usEquities',
      venue: NYSE,
      period: 'week',
      hours: 'regular',
      barIntervalMs: 1_800_000,
    } as const;
    const monday = Array.from({ length: 5 }, (_, i) => 23 + i).flatMap((day) =>
      day === 26 ? [] : sessionBars(day, 9 * 60 + 30, 16 * 60),
    );
    const next = sessionBars(30, 9 * 60 + 30, 10 * 60);
    const full = ta.sessionRangeHistory({ bars: [...monday, ...next], calendar: regular }).value;
    expect(full.at(-1)!.previous).not.toBeNull();
    const fromWednesday = monday.filter((bar) => bar.timestampMs >= et(25, 0));
    expect(
      ta.sessionRangeHistory({ bars: [...fromWednesday, ...next], calendar: regular }).value.at(-1)!
        .previous,
    ).toBeNull();
  });
});

describe('chart timestamps and pivot bars', () => {
  it('warns when timestamps look like Unix seconds', () => {
    const bars = [1, 2, 3].map((close, i) => ({
      timestampMs: 1_794_218_400 + i * 3600,
      open: close,
      high: close,
      low: close,
      close,
    }));
    expect(ta.fairValueGapHistory({ bars }).diagnostics.warnings).toEqual([
      expect.objectContaining({
        code: 'input.suspicious_time',
        message: expect.stringContaining('multiply them by 1000'),
      }),
    ]);
    const millis = bars.map((bar) => ({ ...bar, timestampMs: bar.timestampMs * 1000 }));
    expect(ta.fairValueGapHistory({ bars: millis }).diagnostics.warnings).toEqual([]);
    const early = bars.map((bar, i) => ({ ...bar, timestampMs: i * 60_000 }));
    expect(ta.fairValueGapHistory({ bars: early }).value).toHaveLength(3);
  });
  it('accepts a timestamped chart bar and requires the actual open for DeMark', () => {
    const bar = { timestampMs: Date.UTC(2026, 0, 2), open: 100, high: 110, low: 90, close: 105 };
    expect(ta.pivots(bar, 'classic').pivot).toBeCloseTo(305 / 3, 12);
    const { open: _open, ...withoutOpen } = bar;
    const error = thrown(() => ta.pivots(withoutOpen, 'demark'));
    expect(error.code).toBe(ErrorCode.InputMissingField);
    expect(error.message).toContain("pivots({ open, high, low, close }, 'demark')");
    expect(ta.pivots(withoutOpen, 'classic').resistance).toHaveLength(3);
  });
  it('extends traditional floor pivots to R5 and S5', () => {
    // H 110, L 90, C 105: P = 305/3. R4 = 3P + (H − 3L), R5 = 4P + (H − 4L),
    // S4 = 3P − (3H − L), S5 = 4P − (4H − L); R1–R3 and S1–S3 equal the classic levels.
    const levels = ta.pivots({ high: 110, low: 90, close: 105 }, 'traditional');
    const classic = ta.pivots({ high: 110, low: 90, close: 105 }, 'classic');
    const expected = {
      resistance: [340 / 3, 365 / 3, 400 / 3, 435 / 3, 470 / 3],
      support: [280 / 3, 245 / 3, 220 / 3, 195 / 3, 170 / 3],
    };
    for (const side of ['resistance', 'support'] as const) {
      expect(levels[side]).toHaveLength(5);
      levels[side].forEach((level, i) => expect(level).toBeCloseTo(expected[side][i]!, 10));
      expect(levels[side].slice(0, 3)).toEqual(classic[side]);
    }
    expect(levels.assumptions.method).toBe('traditional');
  });
});
