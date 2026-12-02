import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError } from '@totalfinance/core';
import * as ta from '@totalfinance/technical-analysis';

const bars = [10, 12, 11, 15, 13, 14, 16, 12, 13, 11].map((close) => ({
  open: close,
  close,
  high: close + 1,
  low: close - 1,
}));

describe('named study contracts', () => {
  it('matches rational, separately calculated two-stage smoothing and trigger vectors', () => {
    // A composite point exists only once every field exists: SMI 25 at bar 4 seeds the signal,
    // and the first point is bar 5 (SMI 800/65, signal (25 + 800/65)/2).
    const smi = ta.stochasticMomentumIndex.explain(bars, { period: 3, smooth: 2, signal: 2 });
    expect(smi.diagnostics.warmup).toBe(5);
    expect(smi.value[4]).toEqual({ smi: NaN, signal: NaN });
    expect(smi.value[5]!.smi).toBeCloseTo(800 / 65, 12);
    expect(smi.value[5]!.signal).toBeCloseTo(485 / 26, 12);
    expect(smi.value[9]!.smi).toBeCloseTo(-203600 / 5449, 12);
    const stream = ta.stochasticMomentumIndex.stream({ period: 3, smooth: 2, signal: 2 });
    expect(bars.slice(0, 5).map((bar) => stream.next(bar))).toEqual([null, null, null, null, null]);
    const dss = ta.doubleSmoothedStochastics.explain(bars, { period: 3, smooth: 2, trigger: 2 });
    expect(dss.diagnostics.warmup).toBe(7);
    expect(dss.value[6]).toEqual({ dss: NaN, trigger: NaN });
    expect(dss.value[9]!.dss).toBeCloseTo(50 / 27, 12);
    expect(dss.value[9]!.trigger).toBeCloseTo(500 / 81, 12);
  });
  it('requires opens and counts only intrabar movement even across gaps', () => {
    const candles = [
      { open: 100, close: 103, high: 108, low: 95 },
      { open: 41, close: 40, high: 43, low: 38 },
    ];
    expect(ta.intradayMomentumIndex(candles, { period: 2 })).toEqual([NaN, 75]);
    const stream = ta.intradayMomentumIndex.stream({ period: 2 });
    stream.next(candles[0]!);
    const before = stream.toJSON();
    // @ts-expect-error the named boundary requires open in both TypeScript and JavaScript
    expect(() => stream.next({ high: 2, low: 1, close: 2 })).toThrow(InputError);
    expect(stream.toJSON()).toEqual(before);
    expect(stream.next(candles[1]!)).toBe(75);
  });
  it('keeps the forming daily bar out of both trailing references', () => {
    const days = [
      { high: 12, low: 10, close: 11 },
      { high: 24, low: 20, close: 21 },
      { high: 39, low: 30, close: 37 },
    ];
    const result = ta.averageDailyRange(days, { period: 2 });
    expect(result[2]).toEqual({
      averageRange: 3,
      averageRangePercent: 20,
      currentRange: 9,
      rangeUsedPercent: 300,
    });
    const changed = ta.averageDailyRange([...days.slice(0, 2), { high: 60, low: 30, close: 41 }], {
      period: 2,
    });
    expect(changed[2]).toEqual({ ...result[2], currentRange: 30, rangeUsedPercent: 1000 });
  });
  it('defines flat windows, zero reference prices and recovery when they roll out', () => {
    const flat = Array.from({ length: 40 }, () => ({ open: 10, high: 10, low: 10, close: 10 }));
    expect(ta.stochasticMomentumIndex(flat).at(-1)).toEqual({ smi: 0, signal: 0 });
    expect(ta.doubleSmoothedStochastics(flat).at(-1)).toEqual({ dss: 50, trigger: 50 });
    expect(ta.intradayMomentumIndex(flat).at(-1)).toBe(50);
    const adr = ta.averageDailyRange([{ high: 0, low: 0, close: 0 }, ...flat], { period: 1 });
    expect(adr[1]).toEqual({
      averageRange: 0,
      averageRangePercent: null,
      currentRange: 0,
      rangeUsedPercent: null,
    });
    expect(adr[2]!.averageRangePercent).toBe(0);
  });
  it('uses lagged Wilder medians for each Alligator line and a short SMA of AO for acceleration', () => {
    const ramp = [1, 2, 3, 7].map((close) => ({ high: close + 1, low: close - 1, close }));
    const shifted = ta.williamsAlligator(ramp, {
      jawPeriod: 2,
      teethPeriod: 2,
      lipsPeriod: 2,
      jawOffset: 2,
      teethOffset: 1,
      lipsOffset: 0,
    });
    expect(shifted[3]).toEqual({ jaw: 1.5, teeth: 2.25, lips: 4.625 });
    expect(ta.acceleratorOscillator(ramp, { fast: 2, slow: 3, signal: 2 })).toEqual([
      NaN,
      NaN,
      NaN,
      0.25,
    ]);
  });
  it('supports supplied universe counts, ratio adjustment, no participants and explicit EMA seeds', () => {
    expect(ta.netAdvances({ advances: 21, declines: 80 })).toBe(-59);
    expect(ta.netAdvances({ advances: 3, declines: 1, ratioAdjusted: true })).toBe(500);
    expect(ta.netAdvances({ advances: 0, declines: 0, ratioAdjusted: true })).toBe(0);
    expect(() => ta.netAdvances({ advances: 1.2, declines: 0 })).toThrow(InputError);
    const oscillator = ta.mcClellanOscillator([0, 6, 0, 3], { fast: 2, slow: 3 });
    expect(oscillator.slice(0, 3)).toEqual([NaN, NaN, -1]);
    expect(oscillator[3]).toBeCloseTo(-1 / 6, 12);
  });
  it('keeps bare smi on the existing study and resolves qualified vendor names', () => {
    expect(ta.resolveIndicator('smi')?.indicator).toBe(ta.smiErgodic);
    expect(ta.resolveIndicator('TAAPI:smi')?.indicator).toBe(ta.stochasticMomentumIndex);
    expect(ta.resolveIndicator('taapi:adr')?.indicator).toBe(ta.averageDailyRange);
  });
  it('reproduces dated published TAAPI fields on archived Binance hourly history', () => {
    const fixture = JSON.parse(
      readFileSync(new URL('./golden/binance-btcusdt-2026-11-09.json', import.meta.url), 'utf8'),
    ) as {
      firstTimestampMs: number;
      intervalMs: number;
      candles: [number, number, number, number][];
    };
    const history = fixture.candles.map(([open, high, low, close]) => ({ open, high, low, close }));
    expect(fixture.firstTimestampMs + (history.length - 1) * fixture.intervalMs).toBe(
      1794218400000,
    );
    const adr = ta.averageDailyRange(history).at(-1)!;
    expect(adr.averageRange).toBeCloseTo(757.7764285714272, 8);
    expect(adr.averageRangePercent).toBeCloseTo(1.0217035570746713, 10);
    const alligator = ta.williamsAlligator(history).at(-1)!;
    expect(alligator.jaw).toBeCloseTo(75535.12730142185, 6);
    expect(alligator.teeth).toBeCloseTo(75202.66407260147, 6);
    expect(alligator.lips).toBeCloseTo(74730.69085666758, 6);
    const dss = ta.doubleSmoothedStochastics(history).at(-1)!;
    expect(dss.dss).toBeCloseTo(28.24291340614951, 8);
    expect(dss.trigger).toBeCloseTo(40.3182001809556, 8);
  });
});
