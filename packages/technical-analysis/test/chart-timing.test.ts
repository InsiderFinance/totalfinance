import { describe, expect, it } from 'vitest';
import * as ta from '@totalfinance/technical-analysis';

const minute = 60_000;
function flat(prices: readonly number[]): ta.TimeBar[] {
  return prices.map((price, i) => ({
    timestampMs: i * minute,
    open: price,
    high: price,
    low: price,
    close: price,
  }));
}
function lows(values: readonly number[], spread: number): ta.TimeBar[] {
  return values.map((low, i) => ({
    timestampMs: i * minute,
    open: low + spread / 2,
    high: low + spread,
    low,
    close: low + spread / 2,
  }));
}
/** Deterministic random walk with independent wicks, for prefix-replay properties. */
function walk(length: number, seed: number): ta.TimeBar[] {
  let state = seed >>> 0;
  const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
  let price = 100;
  return Array.from({ length }, (_, i) => {
    const open = price;
    const close = Math.round(open * (1 + (next() - 0.5) * 0.04) * 100) / 100;
    const high = Math.round(Math.max(open, close) * (1 + next() * 0.01) * 100) / 100;
    const low = Math.round(Math.min(open, close) * (1 - next() * 0.01) * 100) / 100;
    price = close;
    return { timestampMs: i * minute, open, high, low, close };
  });
}

describe('zigzag confirmation', () => {
  it('records the bar that completes each reversal and keeps the final pivot provisional', () => {
    const bars = flat([100, 110, 108, 104]);
    expect(ta.zigzag(bars, { deviation: 5 }).pivots).toEqual([
      { index: 0, price: 100, kind: 'low', confirmedIndex: 1 },
      { index: 1, price: 110, kind: 'high', confirmedIndex: 3 },
      { index: 3, price: 104, kind: 'low', confirmedIndex: null },
    ]);
    const structure = ta.zigzagStructure({ bars, deviation: 5 }).value;
    expect(structure.map((p) => [p.index, p.confirmedAt?.index ?? null, p.provisional])).toEqual([
      [0, 1, false],
      [1, 3, false],
      [3, null, true],
    ]);
    expect(structure[1]!.confirmedAt).toEqual({ index: 3, timestampMs: 3 * minute });
  });

  it('does not confirm a reversal on the bar that set the extreme', () => {
    // Open and low at 100, high and close at 112: a rise that the same bar's low cannot reverse.
    const bars = [
      { timestampMs: 0, open: 100, high: 100, low: 100, close: 100 },
      { timestampMs: minute, open: 100, high: 112, low: 100, close: 112 },
    ];
    expect(ta.zigzag(bars, { deviation: 5 }).pivots).toEqual([
      { index: 0, price: 100, kind: 'low', confirmedIndex: 1 },
      { index: 1, price: 112, kind: 'high', confirmedIndex: null },
    ]);
    // A later bar can confirm the high that an earlier bar set.
    const reversal = [
      ...bars,
      { timestampMs: 2 * minute, open: 105, high: 106, low: 104, close: 105 },
    ];
    expect(ta.zigzag(reversal, { deviation: 5 }).pivots[1]).toEqual({
      index: 1,
      price: 112,
      kind: 'high',
      confirmedIndex: 2,
    });
  });

  it('never exposes a pivot before a prefix ending at its confirmation bar can see it', () => {
    for (const seed of [1, 2, 3, 4]) {
      const bars = walk(200, seed);
      const full = ta.zigzagStructure({ bars, deviation: 3 }).value;
      expect(full.length).toBeGreaterThan(10);
      for (const pivot of full.filter((p) => !p.provisional)) {
        const at = pivot.confirmedAt!.index;
        const confirmedIn = (n: number) =>
          ta
            .zigzagStructure({ bars: bars.slice(0, n), deviation: 3 })
            .value.some((p) => p.index === pivot.index && p.kind === pivot.kind && !p.provisional);
        expect(confirmedIn(at + 1)).toBe(true);
        expect(confirmedIn(at)).toBe(false);
      }
    }
  });
});

describe('support and resistance evidence is point-in-time', () => {
  it('does not regroup earlier swings when a later swing arrives', () => {
    const bars = lows([102, 100, 102, 100.45, 102, 101, 99.6, 102], 2);
    const support = (n: number) =>
      ta
        .supportResistanceEvidence({ bars: bars.slice(0, n), strength: 1 })
        .levels.filter((l) => l.origin === 'support')
        .map((l) => [Number(l.price.toFixed(6)), l.swingTouches.map((t) => t.index)]);
    expect(support(5)).toEqual([[100.225, [1, 3]]]);
    // The later 99.6 swing starts its own level instead of regrouping the confirmed one.
    expect(support(8)).toEqual([
      [99.6, [6]],
      [100.225, [1, 3]],
    ]);
  });

  it('never reports a resistance price or break before that level exists', () => {
    const bars = flat([90, 100, 90, 101, 90, 104, 90, 99.2, 90]);
    const resistance = (n: number) =>
      ta
        .supportResistanceEvidence({ bars: bars.slice(0, n), strength: 1, toleranceFraction: 0.01 })
        .levels.filter((l) => l.origin === 'resistance');
    const full = resistance(bars.length);
    for (const level of full) {
      const visible = resistance(level.confirmedAt.index + 1);
      expect(visible.some((l) => l.price === level.price)).toBe(true);
      if (level.firstBreak)
        expect(level.firstBreak.index).toBeGreaterThanOrEqual(level.confirmedAt.index);
    }
    expect(full.find((l) => l.price === 101)).toBeUndefined();
  });

  it('reproduces every full-history level from the prefix ending at its confirmation', () => {
    for (const seed of [11, 12, 13, 14, 15, 16]) {
      const bars = walk(220, seed);
      const full = ta.supportResistanceEvidence({ bars }).levels;
      expect(full.length).toBeGreaterThan(5);
      for (const level of full) {
        const at = level.confirmedAt.index;
        const prefix = ta.supportResistanceEvidence({ bars: bars.slice(0, at + 1) }).levels;
        const same = prefix.find(
          (l) =>
            l.origin === level.origin &&
            l.price === level.price &&
            JSON.stringify(l.swingTouches) === JSON.stringify(level.swingTouches),
        );
        expect(same, `seed ${seed} level ${level.price}`).toBeDefined();
        if (level.firstBreak) {
          const atBreak = ta
            .supportResistanceEvidence({ bars: bars.slice(0, level.firstBreak.index + 1) })
            .levels.find((l) => l.origin === level.origin && l.price === level.price);
          expect(atBreak?.firstBreak).toEqual(level.firstBreak);
        }
      }
    }
  });
});

describe('trendline breaks', () => {
  it('drops a support line once a close breaks it, even before a new pivot forms', () => {
    const rising = [11, 10, 12, 11, 13, 12, 14, 13.5];
    const options = {
      left: 1,
      right: 1,
      minimumTouches: 3,
      tolerance: { type: 'absolute' as const, priceDistance: 0.1 },
    };
    const supportOf = (values: number[]) =>
      ta
        .trendlineEvidence({ bars: lows(values, 1), ...options })
        .value.filter((l) => l.side === 'support')
        .map((l) => l.touches.map((p) => p.index));
    expect(supportOf([...rising, 15])).toEqual([[1, 3, 5]]);
    expect(supportOf([...rising, 6, 2])).toEqual([]);
  });
});

describe('high-volume nodes', () => {
  it('treats a flat profile with rounding noise as one plateau', () => {
    const report = ta.highVolumeNodes({
      source: 'bars',
      bars: [{ timestampMs: 0, open: 1, high: 2, low: 1, close: 2, volume: 30 }],
      bins: 3,
    });
    expect(report.nodes).toHaveLength(1);
    expect(report.nodes[0]!.low).toBe(1);
    expect(report.nodes[0]!.high).toBe(2);
    expect(report.nodes[0]!.volume).toBeCloseTo(30, 12);
  });

  it('warns when trade times look like Unix seconds', () => {
    const trades = [
      { time: 1_764_547_200, price: 100, size: 2 },
      { time: 1_764_547_260, price: 101, size: 1 },
    ];
    expect(ta.highVolumeNodes({ source: 'trades', trades }).diagnostics.warnings).toEqual([
      expect.objectContaining({
        code: 'input.suspicious_time',
        message: expect.stringMatching(/trades\[\]\.time.*multiply them by 1000/),
      }),
    ]);
    const milliseconds = trades.map((t) => ({ ...t, time: t.time * 1000 }));
    const report = ta.highVolumeNodes({ source: 'trades', trades: milliseconds });
    expect(report.window.observations).toBe(2);
    expect(report.diagnostics.warnings).toEqual([]);
  });
});
