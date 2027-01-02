/**
 * A ratio over the spread of returns needs a spread. Equal returns rarely average to exactly
 * themselves, so their deviation comes out near 1e-19 instead of 0, and the ratio near 1e17. `beta`
 * divides by the spread of the benchmark in the same way. These tests hold both sides: no spread gives
 * no number, and a tiny real spread still gives one.
 */

import { describe, expect, it } from 'vitest';
import { WarningCode } from '@totalfinance/core';
import {
  alpha,
  autocorrelationAdjustedSharpe,
  beta,
  informationRatio,
  rollingSharpe,
  sharpe,
  sortino,
  treynor,
} from '@totalfinance/performance';

const LENGTHS = [2, 3, 5, 7, 10, 21, 63, 252, 1000];
const RATES = Array.from({ length: 121 }, (_, i) => (i - 60) * 0.00013);

/** Growth at one rate, as prices and back. Each return differs from the next by rounding alone. */
function returnsFromPrices(rate: number, length: number): number[] {
  const prices = Array.from({ length: length + 1 }, (_, i) => 100 * (1 + rate) ** i);
  return prices.slice(1).map((price, i) => price / prices[i]! - 1);
}

/** The same growth as differences of log prices, for an asset priced near 50,000. */
function logReturnsFromPrices(rate: number, length: number): number[] {
  const logs = Array.from({ length: length + 1 }, (_, i) => Math.log(50_000 * (1 + rate) ** i));
  return logs.slice(1).map((log, i) => log - logs[i]!);
}

/** Each ratio as one number. `rollingSharpe` uses a window of the whole series. */
const ratios: Record<string, (returns: number[], riskFreeRate: number) => number | null> = {
  sharpe: (returns, riskFreeRate) => sharpe(returns, { riskFreeRate }),
  informationRatio: (returns, riskFreeRate) =>
    informationRatio(
      returns,
      returns.map(() => riskFreeRate / 252),
    ),
  rollingSharpe: (returns, riskFreeRate) => {
    const last = rollingSharpe(returns, returns.length, { riskFreeRate }).at(-1)!;
    return Number.isNaN(last) ? null : last;
  },
  autocorrelationAdjustedSharpe: (returns, riskFreeRate) =>
    autocorrelationAdjustedSharpe(returns, { riskFreeRate }).value.sharpe,
  // With the steady return as its target, no period falls short of it.
  sortino: (returns, riskFreeRate) => sortino(returns, { riskFreeRate, targetReturn: returns[0]! }),
};

describe.each(Object.entries(ratios))('%s of returns that do not vary', (_, ratio) => {
  it.each([
    ['equal returns', (rate: number, length: number) => new Array<number>(length).fill(rate)],
    ['one growth rate, read from prices', returnsFromPrices],
    ['one growth rate, read from log prices', logReturnsFromPrices],
  ])('is null for %s', (__, series) => {
    const wrong: string[] = [];
    for (const length of LENGTHS) {
      for (const rate of RATES) {
        for (const riskFreeRate of [0, 0.04]) {
          const value = ratio(series(rate, length), riskFreeRate);
          if (value !== null) wrong.push(`${length} × ${rate}, ${riskFreeRate}: ${value}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });
});

describe('a very steady series keeps its ratio', () => {
  // ±spread around an average, so the sample deviation is spread · √(n / (n − 1)).
  it.each([
    [0.0039, 1e-6, 252],
    [0.0039, 1e-10, 252],
    [0.0039, 1e-12, 252],
    [0.0039, 1e-12, 10_000],
    [-0.0039, 1e-12, 252],
    [0.00000001, 1e-14, 1000],
  ])('average %d, spread ±%d, %d returns', (average, spread, length) => {
    const returns = Array.from({ length }, (_, i) => average + (i % 2 === 0 ? spread : -spread));
    const expected = (average / (spread * Math.sqrt(length / (length - 1)))) * Math.sqrt(252);
    for (const name of ['sharpe', 'informationRatio', 'rollingSharpe']) {
      expect(ratios[name]!(returns, 0)! / expected, name).toBeCloseTo(1, 4);
    }
    expect(autocorrelationAdjustedSharpe(returns).value.sharpe! / expected).toBeCloseTo(1, 4);
    // Half the returns fall short of the average by the spread.
    const shortfall = (average / (spread / Math.SQRT2)) * Math.sqrt(252);
    expect(sortino(returns, { targetReturn: average })! / shortfall).toBeCloseTo(1, 4);
  });
});

it('is null when a fund and its benchmark both grow at a fixed rate', () => {
  for (const length of LENGTHS) {
    for (const rate of RATES) {
      const fund = returnsFromPrices(rate, length);
      expect(informationRatio(fund, returnsFromPrices(rate / 3, length))).toBeNull();
    }
  }
});

describe('beta, alpha and treynor against a benchmark that does not vary', () => {
  const fund = (length: number) => Array.from({ length }, (_, i) => 0.01 * Math.sin(i * 1.3 + 1));

  it.each([
    ['equal returns', (rate: number, length: number) => new Array<number>(length).fill(rate)],
    ['one growth rate, read from prices', returnsFromPrices],
    ['one growth rate, read from log prices', logReturnsFromPrices],
  ])('are null for %s', (_, series) => {
    const wrong: string[] = [];
    for (const length of LENGTHS) {
      for (const rate of RATES) {
        const steady = series(rate, length);
        const values = {
          beta: beta(fund(length), steady),
          alpha: alpha(fund(length), steady),
          treynor: treynor(fund(length), steady),
          // A fund that does not vary has a beta of 0, so it has no return per unit of beta.
          'treynor of a steady fund': treynor(steady, fund(length)),
        };
        for (const [name, value] of Object.entries(values)) {
          if (value !== null) wrong.push(`${name}, ${length} × ${rate}: ${value}`);
        }
      }
    }
    expect(wrong).toEqual([]);
  });

  it.each([
    [0.0039, 1e-10],
    [0.0039, 1e-12],
    [-0.0039, 1e-12],
  ])('keep their value for a benchmark of %d ± %d', (average, spread) => {
    const benchmark = Array.from({ length: 252 }, (_, i) => average + (i % 2 ? spread : -spread));
    // The fund moves three times as far as the benchmark, around the same average.
    const geared = benchmark.map((value) => average + 3 * (value - average));
    expect(beta(geared, benchmark)).toBeCloseTo(3, 2);
    expect(alpha(geared, benchmark)! / (-2 * average * 252)).toBeCloseTo(1, 2);
    expect(treynor(geared, benchmark)! / (((1 + average) ** 252 - 1) / 3)).toBeCloseTo(1, 2);
  });

  it('say why there is no value', () => {
    for (const metric of [beta, alpha, treynor]) {
      const { value, diagnostics } = metric.explain([0.01, -0.02, 0.03], [0.0039, 0.0039, 0.0039]);
      expect(value).toBeNull();
      expect(diagnostics.warnings.map((warning) => warning.code)).toEqual([
        WarningCode.DegenerateInput,
      ]);
    }
  });
});

it('rollingSharpe is NaN only for the windows that do not vary', () => {
  const returns = Array.from({ length: 60 }, (_, i) =>
    i < 30 ? 0.01 * Math.sin(i * 1.3) : 0.0039,
  );
  const values = rollingSharpe(returns, 10);
  // The first window of ten equal returns ends at index 39.
  expect(values.slice(9, 39).every(Number.isFinite)).toBe(true);
  expect(values.slice(39).every(Number.isNaN)).toBe(true);
});

it('says why three returns of 0.0039 have no Sharpe ratio', () => {
  const { value, diagnostics } = sharpe.explain([0.0039, 0.0039, 0.0039]);
  expect(value).toBeNull();
  expect(diagnostics.warnings.map((warning) => warning.code)).toEqual([
    WarningCode.DegenerateInput,
  ]);
});
