import { describe, expect, it } from 'vitest';
import * as ta from '@totalfinance/technical-analysis';

const flat = (prices: readonly number[]) =>
  prices.map((price, i) => ({
    timestampMs: i * 60_000,
    open: price,
    high: price,
    low: price,
    close: price,
  }));

describe('vendor bindings survive ordinary TypeScript options', () => {
  it('treats an explicitly undefined parameter as omitted', () => {
    const bbw = ta.resolveIndicator('taapi:bbw')!.indicator;
    expect(bbw([9, 11], { period: 2, standardDeviation: 1, unit: undefined }).at(-1)).toBe(20);
    expect(bbw([9, 11], { period: 2, standardDeviation: 1 }).at(-1)).toBe(20);
  });

  it('returns the bound name from search so a calculation keeps the vendor units', () => {
    const [row] = ta.searchIndicators({ query: 'taapi:bbw' }).indicators;
    expect(row).toMatchObject({ name: 'taapi:bbw', defaults: { unit: 'percent' } });
    const indicator = ta.resolveIndicator(row!.name)!.indicator;
    expect(indicator([9, 11], { period: 2, standardDeviation: 1 }).at(-1)).toBe(20);
  });
});

describe('TA-Lib extreme positions follow its tie rule', () => {
  const positions = (name: string, values: number[]) =>
    (ta.resolveIndicator(name)!.indicator as (v: number[], p: object) => unknown[])(values, {
      period: 2,
    });
  it('names the newest of equal extremes, as TA-Lib 0.8.3 does', () => {
    expect(positions('MAXINDEX', [5, 5])).toEqual([NaN, 1]);
    expect(positions('MININDEX', [5, 5])).toEqual([NaN, 1]);
    expect(positions('MINMAXINDEX', [5, 5])).toEqual([
      { minIndex: NaN, maxIndex: NaN },
      { minIndex: 1, maxIndex: 1 },
    ]);
    expect(positions('MAXINDEX', [1, 2, 2])).toEqual([NaN, 1, 2]);
    expect(positions('taapi:minindex', [3, 2, 2])).toEqual([NaN, 1, 2]);
    expect(positions('MINMAXINDEX', [3, 2, 2])).toEqual([
      { minIndex: NaN, maxIndex: NaN },
      { minIndex: 1, maxIndex: 0 },
      { minIndex: 2, maxIndex: 2 },
    ]);
  });
  it('keeps naming the newest tie after the earlier extreme leaves the window', () => {
    expect(positions('MAXINDEX', [2, 2, 1])).toEqual([NaN, 1, 1]);
    expect(positions('MAXINDEX', [5, 1, 5, 1])).toEqual([NaN, 0, 2, 2]);
  });
  it('keeps the earliest equal extreme for the bars-ago default', () => {
    expect(ta.rollingMaxIndex([1, 2, 2], { period: 2 })).toEqual([NaN, 0, 1]);
  });
  it('matches batch, stream and restore in position mode', () => {
    const values = [3, 5, 5, 1, 5, 2, 2, 7, 7, 1];
    const batch = ta.rollingMaxIndex(values, { period: 3, indexBasis: 'position' });
    let stream = ta.rollingMaxIndex.stream({ period: 3, indexBasis: 'position' });
    values.forEach((value, i) => {
      stream = ta.rollingMaxIndex.fromJSON(JSON.parse(JSON.stringify(stream.toJSON())));
      expect(stream.next(value) ?? NaN).toEqual(batch[i]);
    });
  });
});

describe('candle patterns need every open in their window', () => {
  it('does not let a missing historical open shrink the long-body baseline', () => {
    const bars = [
      ...Array.from({ length: 10 }, () => ({ open: 100, high: 111, low: 100, close: 110 })),
      { open: 100, high: 111, low: 100, close: 109.5 },
    ];
    expect(ta.openingMarubozu(bars, {}).at(-1)).toBe(0);
    const { open: _missing, ...noOpen } = bars[0]!;
    expect(ta.openingMarubozu([noOpen as (typeof bars)[number], ...bars.slice(1)], {}).at(-1)).toBe(
      0,
    );
  });
});

describe('zigzag needs real movement', () => {
  it('confirms nothing on flat zero or negative prices', () => {
    expect(
      ta
        .zigzag(flat([-10, -10, -10]), { deviation: 5 })
        .pivots.filter((p) => p.confirmedIndex !== null),
    ).toEqual([]);
    expect(ta.zigzag(flat([0, 0]), { deviation: 5 }).pivots).toEqual([]);
  });
  it('measures a reversal against the magnitude of a negative extreme', () => {
    expect(ta.zigzag(flat([-10, -10.6]), { deviation: 5 }).pivots[0]).toEqual({
      index: 0,
      price: -10,
      kind: 'high',
      confirmedIndex: 1,
    });
  });
});

describe('high-volume nodes on a narrow high-priced range', () => {
  it('treats one uniform candle as a single plateau', () => {
    const report = ta.highVolumeNodes({
      source: 'bars',
      bars: [{ timestampMs: 0, open: 1000, high: 1000.01, low: 1000, close: 1000, volume: 30 }],
    });
    expect(report.nodes).toHaveLength(1);
    expect(report.nodes[0]!.low).toBe(1000);
    expect(report.nodes[0]!.high).toBeCloseTo(1000.01, 9);
    expect(report.nodes[0]!.volume).toBeCloseTo(30, 9);
  });
});

describe('the seconds check never refuses valid milliseconds', () => {
  it('computes early-1970 milliseconds and only warns about the ambiguity', () => {
    const january = { timestampMs: Date.UTC(1970, 0, 5), open: 1, high: 1, low: 1, close: 1 };
    const report = ta.fairValueGapHistory({ bars: [january] });
    expect(report.value).toHaveLength(1);
    expect(report.diagnostics.warnings[0]?.message).toMatch(
      /if they really are early-1970 milliseconds, ignore/,
    );
    const may = { ...january, timestampMs: Date.UTC(1970, 4, 1) };
    expect(ta.fairValueGapHistory({ bars: [january, may] }).diagnostics.warnings).toEqual([]);
  });
});

describe('patterns that never read a missing open still report', () => {
  it('keeps a doji whose baseline uses only ranges', () => {
    const bars = Array.from({ length: 11 }, () => ({ open: 100, high: 101, low: 99, close: 100 }));
    expect(ta.candlesticks['doji']!(bars, {}).at(-1)).toBe(100);
    const { open: _missing, ...noOpen } = bars[0]!;
    expect(
      ta.candlesticks['doji']!([noOpen as (typeof bars)[number], ...bars.slice(1)], {}).at(-1),
    ).toBe(100);
    // The current candle's own open is still required.
    const { open: _current, ...currentNoOpen } = bars[10]!;
    expect(
      ta.candlesticks['doji']!(
        [...bars.slice(0, 10), currentNoOpen as (typeof bars)[number]],
        {},
      ).at(-1),
    ).toBe(0);
  });
});

describe('pivots accept any SDK candle shape', () => {
  it('reads OHLC from a guide candle that carries taker volume', () => {
    const candle = {
      timestampMs: Date.UTC(2026, 0, 1),
      open: 100,
      high: 101,
      low: 99,
      close: 100,
      volume: 20,
      takerBuyVolume: 12,
    };
    expect(ta.pivots(candle, 'traditional').pivot).toBe(100);
    expect(() => ta.pivots(candle, 'demark')).not.toThrow();
    expect(() => ta.pivots({ ...candle, hihg: 1 } as never)).toThrow(/hihg/);
  });
});

describe('plain-word search for chart reports', () => {
  it('finds a report when every query word appears in its vocabulary', () => {
    const reportsFor = (query: string) =>
      (ta.searchIndicators({ query }).reports ?? []).map((r) => r.functionName);
    expect(reportsFor('cumulative volume delta')).toContain('anchoredVolumeDelta');
    expect(reportsFor('previous day high')).toContain('sessionRangeHistory');
    expect(reportsFor('taker buy volume')).toContain('candleVolumeSplit');
    expect(reportsFor('zigzag')).toContain('zigzagStructure');
    expect(reportsFor('purple volume delta')).not.toContain('anchoredVolumeDelta');
  });
  it('counts indicators only in total, with reports listed beside them', () => {
    const result = ta.searchIndicators({ query: 'double top' });
    expect(result.total).toBe(0);
    expect(result.reports?.map((r) => r.functionName)).toContain('chartPatterns');
  });
});

describe('zigzagStructure names itself when deviation is missing', () => {
  it('shows the object call', () => {
    const bars = [100, 110].map((price, i) => ({
      timestampMs: i * 60_000,
      open: price,
      high: price,
      low: price,
      close: price,
    }));
    expect(() => ta.zigzagStructure({ bars } as never)).toThrow(
      /zigzagStructure: deviation must be a positive percentage, e\.g\. zigzagStructure\(\{ bars, deviation: 5 \}\)/,
    );
    expect(() => ta.zigzagStructure({ bars, deviation: -1 })).toThrow(/zigzagStructure/);
  });
});

describe('catalog parameter names', () => {
  it('maps the SAR vendor parameters and leaves md unbound', () => {
    const sar = ta.resolveVendorEndpoint('taapi:sar');
    expect(sar).toMatchObject({ parameterNames: { acceleration: 'step', maximum: 'max' } });
    expect(ta.resolveVendorEndpoint('taapi:psar')).toMatchObject({
      parameterNames: { start: 'step', increment: 'step', maximum: 'max' },
    });
    const md = ta.resolveVendorEndpoint('taapi:md');
    expect(md).toMatchObject({ parameters: {} });
    expect(ta.describeIndicator('taapi:md').defaults).toMatchObject({ period: 20 });
  });
});
