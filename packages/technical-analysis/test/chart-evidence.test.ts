import { expect, it } from 'vitest';
import { InputError } from '@totalfinance/core';
import {
  chartPatterns,
  highVolumeNodes,
  momentumLevelSegments,
  supportResistanceEvidence,
  supportResistance,
  type ChartPatternName,
} from '@totalfinance/technical-analysis';
const barsOf = (path: number[]) =>
  path.map((price, index) => ({
    timestampMs: 1_700_000_000_000 + 60_000 * index,
    open: price,
    high: price,
    low: price,
    close: price,
    volume: 10,
  }));
const shapes: [ChartPatternName, ChartPatternName, number[], number, number][] = [
  ['doubleTop', 'doubleBottom', [8, 12, 9, 12, 10, 8], 4, 5],
  ['headAndShoulders', 'inverseHeadAndShoulders', [8, 12, 10, 15, 10, 12, 11, 9], 6, 7],
  [
    'cupAndHandle',
    'inverseCupAndHandle',
    [9, 15, 13, 10, 9, 9.5, 10.5, 13, 15, 13, 14, 16],
    10,
    11,
  ],
  ['ascendingTriangle', 'descendingTriangle', [8, 12, 6, 12, 8, 10, 13], 5, 6],
  ['bullishSymmetricalTriangle', 'bearishSymmetricalTriangle', [8, 16, 4, 14, 6, 10, 13], 5, 6],
];
for (const [direct, inverse, path, confirmed, breakout] of shapes) {
  for (const [name, prices] of [
    [direct, path],
    [inverse, path.map((p) => 30 - p)],
  ] as const) {
    it(`${name} becomes knowable at confirmation and keeps its breakout out of earlier prefixes`, () => {
      const bars = barsOf(prices);
      const find = (end: number) =>
        chartPatterns({
          bars: bars.slice(0, end),
          patterns: [name],
          strength: 1,
          toleranceFraction: 0.001,
        }).patterns.find((p) => p.confirmedAt.index === confirmed);
      expect(find(confirmed)).toBeUndefined();
      const setup = find(confirmed + 1)!;
      expect(setup.state).toBe('awaitingBreakout');
      expect(setup.confirmedAt.timestampMs).toBe(bars[confirmed]!.timestampMs);
      expect(setup.breakout).toBeNull();
      const event = find(bars.length)!;
      expect(event.pivots).toEqual(setup.pivots);
      expect(event.state).toBe('brokenOut');
      expect(event.breakout).toMatchObject({
        index: breakout,
        timestampMs: bars[breakout]!.timestampMs,
        close: prices[breakout],
      });
      expect(event.projectedTarget).toBeCloseTo(
        event.breakout!.level + (event.direction === 'bullish' ? event.height : -event.height),
      );
      if (name === 'doubleTop') expect(event.breakout).toMatchObject({ level: 9, target: 6 });
    });
  }
}

it('filters unrelated shapes, rejects a narrow V and a deep handle, invalidates and expires setups', () => {
  for (const path of [
    [9, 15, 9, 15, 13, 14, 16],
    [9, 15, 13, 10, 9, 9.5, 10.5, 13, 15, 10, 14, 16],
  ]) {
    expect(
      chartPatterns({ bars: barsOf(path), strength: 1, patterns: ['cupAndHandle'] }).patterns,
    ).toEqual([]);
  }
  for (const [tail, state] of [
    [[13, 7], 'invalidated'],
    [[10, 10, 10, 10, 8], 'expired'],
  ] as const) {
    const pattern = chartPatterns({
      bars: barsOf([8, 12, 9, 12, 10, ...tail]),
      strength: 1,
      patterns: ['doubleTop'],
    }).patterns[0]!;
    expect(pattern.state).toBe(state);
    expect(pattern.breakout).toBeNull();
  }
  expect(chartPatterns({ bars: barsOf([1, 2, 3]), patterns: [] }).patterns).toEqual([]);
});
it('keeps original cluster prices, actual touch times, signed distances and closing-break evidence', () => {
  const bars = barsOf([10, 14, 8, 14, 10, 14, 11, 16]);
  const r = supportResistanceEvidence({ bars, strength: 1 });
  const level = r.levels.find((l) => l.price === 14)!;
  expect(supportResistance(bars, { strength: 1 }).resistance[0]).toEqual({ price: 14, touches: 3 });
  expect(level.swingTouches.map((t) => t.index)).toEqual([1, 3, 5]);
  expect(level.lastTouch.timestampMs).toBe(bars[5]!.timestampMs);
  expect(level).toMatchObject({
    origin: 'resistance',
    currentRole: 'support',
    broken: true,
    distancePercent: -12.5,
    confirmedAt: { index: 6 },
    firstBreak: { index: 7 },
  });
  expect(r.nearestSupport).toEqual(level);
  expect(r.nearestResistance).toBeNull();
});
it('clusters equal negative-price swings with the same relative tolerance', () => {
  const bars = barsOf([-5, -2, -6, -2, -5]);
  expect(
    supportResistanceEvidence({ bars, strength: 1 })
      .levels.find((l) => l.price === -2)
      ?.swingTouches.map((t) => t.index),
  ).toEqual([1, 3]);
  expect(supportResistance(bars, { strength: 1 }).resistance).toEqual([{ price: -2, touches: 2 }]);
});
it('keeps threshold segments active until same-side replacement and delays RSI-pivot visibility', () => {
  const bars = barsOf([40, 35, 30, 25, 20, 15, 10, 5, 4, 4.1, 4.2, 4.3, 4.4, 4.5, 4.6]);
  const thresholds = momentumLevelSegments({
    bars,
    method: 'thresholds',
    rsiPeriod: 4,
    cmoPeriod: 1,
  });
  const hits = thresholds.segments.filter((s) => s.side === 'support');
  expect(hits[0]).toMatchObject({
    price: 4.1,
    pivot: { index: 9 },
    start: { index: 9 },
    end: { index: 10 },
  });
  expect(hits.at(-1)!.end).toBeNull();
  const history = barsOf([8, 12, 9, 13, 10, 14, 11, 13, 9, 15]);
  const go = (n: number) =>
    momentumLevelSegments({
      bars: history.slice(0, n),
      method: 'rsiPivots',
      strength: 1,
      rsiPeriod: 2,
      minimumLength: 2,
    }).segments;
  const event = go(history.length)[0]!;
  expect(event.start.index).toBe(event.pivot.index + 2);
  expect(go(event.start.index)).toEqual([]);
  expect(go(event.start.index + 1)[0]).toMatchObject({ ...event, end: null });
});
it('finds distinct volume peaks, merges plateaus and supplies the source window', () => {
  const trades = [1, 2, 3, 4, 5].map((price, i) => ({
    price,
    size: [5, 5, 1, 4, 1][i]!,
    time: 1000 + i,
  }));
  const r = highVolumeNodes({ source: 'trades', trades, bins: 5 });
  expect(r.nodes.map((n) => [n.peakBinVolume, n.volume])).toEqual([
    [5, 10],
    [4, 4],
  ]);
  expect(r.window).toEqual({ observations: 5, startTimestampMs: 1000, endTimestampMs: 1004 });
  expect(
    highVolumeNodes({ source: 'trades', trades, bins: 5, minimumPeakFraction: 1 }).nodes,
  ).toHaveLength(1);
  const bars = barsOf([1, 2, 3, 4, 5]).map((b, i) => ({ ...b, volume: trades[i]!.size }));
  const barResult = highVolumeNodes({ source: 'bars', bars, bins: 5 });
  expect(barResult.nodes).toEqual(r.nodes);
  expect(barResult.assumptions.method).toBe('barRangeOverlap');
  expect(highVolumeNodes({ source: 'bars', bars: [] }).nodes).toEqual([]);
});
it('reports the observed price for a single-price volume window and accepts simultaneous prints', () => {
  const trades = [
    { price: 42, size: 2, time: 1000 },
    { price: 42, size: 3, time: 1000 },
  ];
  expect(highVolumeNodes({ source: 'trades', trades }).nodes).toEqual([
    { low: 42, high: 42, midpoint: 42, volume: 5, peakBinVolume: 5 },
  ]);
  expect(highVolumeNodes({ source: 'bars', bars: barsOf([42, 42]) }).nodes[0]?.midpoint).toBe(42);
  expect(() =>
    highVolumeNodes({ source: 'trades', trades: [trades[0]!, { ...trades[1]!, time: 999 }] }),
  ).toThrow(InputError);
});

it('refuses malformed timestamps, rows, filters and method-specific options at the public door', () => {
  const bars = barsOf([4, 5, 6]);
  expect(() => chartPatterns({ bars: [bars[1]!, bars[0]!] })).toThrow(InputError);
  expect(() => supportResistanceEvidence({ bars: [{ ...bars[0]!, timestampMs: NaN }] })).toThrow(
    InputError,
  );
  // @ts-expect-error unknown pattern
  expect(() => chartPatterns({ bars, patterns: ['cup'] })).toThrow(InputError);
  // @ts-expect-error pivot-only parameter
  expect(() => momentumLevelSegments({ bars, method: 'thresholds', strength: 2 })).toThrow(
    InputError,
  );
  expect(() =>
    // @ts-expect-error missing actual volume
    highVolumeNodes({ source: 'bars', bars: [{ ...bars[0]!, volume: undefined }] }),
  ).toThrow(InputError);
});
