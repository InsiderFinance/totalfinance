/**
 * `autocorrelationAdjustedSharpe` against Lo (2002), equation (20) and Table 2, and statsmodels'
 * Newey–West regression (tools/golden/generate_regimes_returns.py).
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@totalfinance/math';
import {
  type AutocorrelationAdjustedSharpeOptions,
  autocorrelationAdjustedSharpe,
  sharpe,
} from '@totalfinance/performance';

interface Case {
  name: string;
  periodsPerYear: number;
  riskFreeRate: number;
  maximumLag: number;
  sharpe: number;
  adjustedSharpe?: number;
  autocorrelations: number[];
  tStatistic: number;
  pValue: number;
}
const golden = JSON.parse(
  readFileSync(new URL('./fixtures/autocorrelation-sharpe-golden.json', import.meta.url), 'utf8'),
) as { monthly: number[]; daily: number[]; cases: { monthly: Case[]; daily: Case[] } };

const cases = (['monthly', 'daily'] as const).flatMap((series) =>
  golden.cases[series].map((reference) => ({ ...reference, returns: golden[series] })),
);

/** A long series in which each return carries over `carry` of the last one's surprise. */
function carriedReturns(carry: number, size: number): number[] {
  const random = mulberry32(2027);
  let value = 0;
  return Array.from({ length: size }, () => {
    const shock =
      Math.sqrt(-2 * Math.log(1 - random.next())) * Math.cos(2 * Math.PI * random.next());
    value = carry * value + 0.01 * shock;
    return 0.005 + value;
  });
}

describe('autocorrelationAdjustedSharpe', () => {
  it.each(cases)('matches the published methods: $name', ({ returns, ...reference }) => {
    const { periodsPerYear, riskFreeRate, maximumLag } = reference;
    const { value, diagnostics } = autocorrelationAdjustedSharpe(returns, {
      periodsPerYear,
      riskFreeRate,
      maximumLag,
    });
    expect(value.sharpe).toBeCloseTo(reference.sharpe, 11);
    expect(value.autocorrelations).toHaveLength(maximumLag);
    value.autocorrelations.forEach((rho, i) =>
      expect(rho).toBeCloseTo(reference.autocorrelations[i]!, 12),
    );
    expect(value.tStatistic).toBeCloseTo(reference.tStatistic, 10);
    expect(value.pValue).toBeCloseTo(reference.pValue, 10);
    if (reference.adjustedSharpe !== undefined) {
      expect(value.adjustedSharpe).toBeCloseTo(reference.adjustedSharpe, 11);
    }
    expect(diagnostics.warnings).toEqual([]);
  });

  it.each([
    [0.9, 1.21],
    [0.5, 2.12],
    [0.2, 2.88],
    [0, 3.46],
    [-0.2, 4.17],
  ])(
    'annualizes monthly returns with carry-over of %f by about %f, as Lo tabulates',
    (carry, factor) => {
      const { value } = autocorrelationAdjustedSharpe(carriedReturns(carry, 200_000), {
        periodsPerYear: 12,
        maximumLag: 11,
      });
      const monthly = value.sharpe! / Math.sqrt(12);
      expect(Math.abs(value.adjustedSharpe! / monthly / factor - 1)).toBeLessThan(0.01);
    },
  );

  it('lowers the ratio when returns run on and raises it when they reverse', () => {
    const smooth = autocorrelationAdjustedSharpe(golden.monthly, { periodsPerYear: 12 }).value;
    expect(smooth.varianceRatio).toBeGreaterThan(1);
    expect(smooth.adjustedSharpe).toBeLessThan(smooth.sharpe!);
    const reversing = autocorrelationAdjustedSharpe(golden.daily).value;
    expect(reversing.varianceRatio).toBeLessThan(1);
    expect(reversing.adjustedSharpe).toBeGreaterThan(reversing.sharpe!);
  });

  it('chooses the lag from the sample, never beyond a year, and reports it', () => {
    const lag = (size: number, options?: AutocorrelationAdjustedSharpeOptions) =>
      autocorrelationAdjustedSharpe(carriedReturns(0, size), options).assumptions.maximumLag;
    expect(lag(100)).toBe(4);
    expect(lag(2_520)).toBe(8); // 4 · 25.2^(2/9) = 8.19
    expect(lag(2_520, { periodsPerYear: 4 })).toBe(3);
    expect(lag(100, { periodsPerYear: 3.5 })).toBe(3); // A part of a period counts as one.
    expect(lag(40, { periodsPerYear: 1 })).toBe(0);
    expect(lag(2)).toBe(1);
  });

  it('reports null for equal returns even when their average is rounded', () => {
    // `sharpe` alone gives about 1e17 here.
    const { value } = autocorrelationAdjustedSharpe([0.001, 0.001, 0.001], { riskFreeRate: 0.04 });
    expect(value.sharpe).toBeNull();
    expect(value.pValue).toBeNull();
  });

  it('warns when the record is short for the number of lags', () => {
    const codes = (size: number, maximumLag: number) =>
      autocorrelationAdjustedSharpe(carriedReturns(0.3, size), {
        periodsPerYear: 12,
        maximumLag,
      }).diagnostics.warnings.map((w) => w.code);
    expect(codes(119, 11)).toEqual(['model.limitation']);
    expect(codes(120, 11)).toEqual([]);
    expect(codes(60, 3)).toEqual([]);
    expect(autocorrelationAdjustedSharpe([0.01, 0.02]).diagnostics.warnings).toHaveLength(1);
  });

  it('is the ordinary Sharpe ratio with no lags', () => {
    const options = { periodsPerYear: 12, riskFreeRate: 0.02 };
    const { value } = autocorrelationAdjustedSharpe(golden.monthly, { ...options, maximumLag: 0 });
    expect(value.sharpe).toBe(sharpe(golden.monthly, options));
    expect(value.adjustedSharpe).toBe(value.sharpe);
    expect(value.varianceRatio).toBe(1);
    expect(value.autocorrelations).toEqual([]);
  });

  it.each([
    ['no returns', []],
    ['one return', [0.01]],
    ['returns that never vary', [0.01, 0.01, 0.01, 0.01]],
  ])('reports null with a reason for %s', (_, returns) => {
    const { value, diagnostics } = autocorrelationAdjustedSharpe(returns);
    expect(value).toEqual({
      sharpe: null,
      adjustedSharpe: null,
      varianceRatio: null,
      autocorrelations: [],
      tStatistic: null,
      pValue: null,
    });
    expect(diagnostics.warnings.map((w) => w.code)).toEqual(['input.degenerate']);
  });

  it.each([
    [golden.monthly, { maximumLag: 240 }, /maximumLag/],
    [golden.monthly, { maximumLag: -1 }, /maximumLag/],
    [golden.monthly, { maximumLag: 1.5 }, /maximumLag/],
    [golden.monthly, { periodsPerYear: 0 }, /periodsPerYear/],
    [golden.monthly, { lags: 3 }, /lags/],
    [golden.monthly, null, /options/],
    [[0.01, Number.NaN], {}, /returns\[1\]/],
  ])('refuses bad input and names the field (%#)', (returns, options, message) => {
    expect(() =>
      autocorrelationAdjustedSharpe(returns, options as AutocorrelationAdjustedSharpeOptions),
    ).toThrow(message);
  });
});
