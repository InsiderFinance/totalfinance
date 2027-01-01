/** `garchConditionalVariance` against the `arch` package, the fit's own likelihood and refusals. */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { mulberry32 } from '@totalfinance/math';
import {
  type GarchConditionalVarianceInput,
  type GarchFit,
  fitGarch,
  garchConditionalVariance,
  garchForecast,
} from '@totalfinance/volatility';

const golden = JSON.parse(
  readFileSync(new URL('./fixtures/market-regimes-golden.json', import.meta.url), 'utf8'),
) as {
  twoRegimeReturns: number[];
  garch: {
    omega: number;
    alpha: number;
    beta: number;
    meanReturn: number;
    conditionalVariances: number[];
    standardizedResiduals: number[];
    nextVariance: number;
  }[];
};
const RETURNS = golden.twoRegimeReturns;

const fitOf = (parameters: { omega: number; alpha: number; beta: number }): GarchFit => {
  const persistence = parameters.alpha + parameters.beta;
  return {
    ...parameters,
    persistence,
    longRunVariance: parameters.omega / (1 - persistence),
    logLikelihood: null,
    converged: true,
    iterations: 1,
    assumptions: {
      conventionsVersion: 'test',
      mean: 'zero',
      observations: 300,
      initialParameters: 'default',
    },
    diagnostics: { warnings: [] },
  };
};

const close = (actual: number, expected: number, relative: number): void =>
  expect(Math.abs(actual / expected - 1)).toBeLessThan(relative);

describe('garchConditionalVariance', () => {
  it.each(golden.garch)('matches the arch package at omega $omega', (reference) => {
    const { omega, alpha, beta, meanReturn } = reference;
    const result = garchConditionalVariance({
      fit: fitOf({ omega, alpha, beta }),
      returns: RETURNS.slice(0, reference.conditionalVariances.length),
      meanReturn,
    });
    result.conditionalVariances.forEach((v, t) =>
      close(v, reference.conditionalVariances[t]!, 1e-12),
    );
    result.standardizedResiduals.forEach((z, t) =>
      expect(z).toBeCloseTo(reference.standardizedResiduals[t]!, 11),
    );
    close(result.nextVariance, reference.nextVariance, 1e-12);
  });

  const fit = fitGarch(RETURNS);

  it("rebuilds the fit's likelihood when it starts where the fit did", () => {
    const initialVariance = RETURNS.reduce((sum, r) => sum + r * r, 0) / RETURNS.length;
    const { conditionalVariances } = garchConditionalVariance({
      fit,
      returns: RETURNS,
      initialVariance,
    });
    let logLikelihood = 0;
    for (let t = 1; t < RETURNS.length; t++) {
      const variance = conditionalVariances[t]!;
      logLikelihood -= 0.5 * (Math.log(2 * Math.PI * variance) + RETURNS[t]! ** 2 / variance);
    }
    expect(logLikelihood).toBeCloseTo(fit.logLikelihood!, 7);
  });

  it('starts at the long-run variance, says so, and uses only earlier returns', () => {
    const { conditionalVariances, assumptions } = garchConditionalVariance({
      fit,
      returns: RETURNS,
    });
    expect(conditionalVariances[0]).toBe(fit.longRunVariance);
    expect(assumptions).toMatchObject({ initialVariance: fit.longRunVariance, meanReturn: 0 });
    const shocked = garchConditionalVariance({
      fit,
      returns: [...RETURNS.slice(0, 50), 0.5, ...RETURNS.slice(51)],
    });
    expect(shocked.conditionalVariances.slice(0, 51)).toEqual(conditionalVariances.slice(0, 51));
    expect(shocked.conditionalVariances[51]).toBeGreaterThan(conditionalVariances[51]!);
  });

  it('hands over to garchForecast one period later', () => {
    const { nextVariance } = garchConditionalVariance({ fit, returns: RETURNS });
    const { variancePath } = garchForecast({
      fit,
      lastVariance: nextVariance,
      horizonPeriods: 1,
    });
    // Two periods out, the squared return is expected to equal the variance before it.
    close(variancePath[0]!, fit.omega + (fit.alpha + fit.beta) * nextVariance, 1e-10);
  });

  it('asks for the mean that a sample-mean fit removed', () => {
    const sample = fitGarch(RETURNS, { mean: 'sample' });
    expect(() => garchConditionalVariance({ fit: sample, returns: RETURNS })).toThrow(
      /meanReturn is required/,
    );
    const meanReturn = RETURNS.reduce((sum, r) => sum + r, 0) / RETURNS.length;
    const result = garchConditionalVariance({ fit: sample, returns: RETURNS, meanReturn });
    expect(result.assumptions.meanReturn).toBe(meanReturn);
  });

  it('asks for a start when volatility changed level and the fit has no usable long-run variance', () => {
    const random = mulberry32(11);
    const returns = Array.from(
      { length: 500 },
      (_, t) =>
        (t < 250 ? 0.006 : 0.02) *
        Math.sqrt(-2 * Math.log(1 - random.next())) *
        Math.cos(2 * Math.PI * random.next()),
    );
    const shifted = fitGarch(returns);
    expect(Math.sqrt(shifted.longRunVariance * 252)).toBeGreaterThan(5); // 500% a year
    expect(() => garchConditionalVariance({ fit: shifted, returns })).toThrow(
      /initialVariance is required/,
    );
    const { nextVariance } = garchConditionalVariance({
      fit: shifted,
      returns,
      initialVariance: returns.reduce((sum, r) => sum + r * r, 0) / returns.length,
    });
    expect(Math.sqrt(nextVariance)).toBeGreaterThan(0.01);
    expect(Math.sqrt(nextVariance)).toBeLessThan(0.03);
  });

  it('returns only the start when there are no returns yet', () => {
    const result = garchConditionalVariance({ fit, returns: [] });
    expect(result.conditionalVariances).toEqual([]);
    expect(result.nextVariance).toBe(fit.longRunVariance);
  });

  it('refuses a fit that found no variance process', () => {
    const flat = fitGarch(new Array<number>(60).fill(0));
    expect(flat.converged).toBe(false);
    expect(() => garchConditionalVariance({ fit: flat, returns: RETURNS })).toThrow(/fit\.omega/);
  });

  it.each([
    [{ returns: RETURNS }, /fit/],
    [{ fit }, /returns/],
    [{ fit, returns: [0.01, Number.NaN] }, /returns\[1\]/],
    [{ fit, returns: RETURNS, initialVariance: 0 }, /initialVariance/],
    [{ fit, returns: RETURNS, meanReturn: Number.NaN }, /meanReturn/],
    [{ fit: { ...fit, alpha: -0.1 }, returns: RETURNS }, /fit\.alpha/],
    [{ fit, returns: RETURNS, lastVariance: 0.01 }, /lastVariance/],
  ])('refuses bad input and names the field (%#)', (input, message) => {
    expect(() =>
      garchConditionalVariance(input as unknown as GarchConditionalVarianceInput),
    ).toThrow(message);
  });
});
