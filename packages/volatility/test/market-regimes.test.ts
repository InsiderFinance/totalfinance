/**
 * `fitMarketRegimes` and `marketRegimeProbabilities` against every path written out, statsmodels and a
 * general-purpose optimizer (tools/golden/generate_regimes_returns.py), and their edge cases.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { InputError } from '@totalfinance/core';
import { mulberry32 } from '@totalfinance/math';
import {
  type MarketRegimeFit,
  type MarketRegimeFitOptions,
  type MarketRegimeProbabilitiesInput,
  fitMarketRegimes,
  marketRegimeProbabilities,
} from '@totalfinance/volatility';

interface Model {
  means: number[];
  variances: number[];
  transitionMatrix: number[][];
  initialProbabilities: number[];
}
interface Probabilities {
  logLikelihood: number;
  filteredProbabilities: number[][];
  smoothedProbabilities: number[][];
}
interface ReferenceFit {
  logLikelihood: number;
  means: number[];
  variances: number[];
  transitionMatrix: number[][];
  firstRegime: number;
  longRunShares: number[];
  bayesianInformationCriterion: number;
  singleRegimeBayesianInformationCriterion: number;
}
const golden = JSON.parse(
  readFileSync(new URL('./fixtures/market-regimes-golden.json', import.meta.url), 'utf8'),
) as {
  shortReturns: number[];
  everyPath: ({ model: Model } & Probabilities)[];
  twoRegimeReturns: number[];
  statsmodels: { model: Model; observations: number } & Probabilities;
  twoRegimeFit: ReferenceFit;
  threeRegimeReturns: number[];
  threeRegimeFit: ReferenceFit;
};

/** A fit holding the given model, for testing the probabilities apart from the search. */
function fitOf(model: Model): MarketRegimeFit {
  return {
    regimes: model.means.map((meanReturn, k) => ({
      meanReturn,
      variance: model.variances[k]!,
      annualizedVolatility: Math.sqrt(model.variances[k]! * 252),
      longRunShare: null,
      expectedDurationPeriods: null,
    })),
    transitionMatrix: model.transitionMatrix,
    initialProbabilities: model.initialProbabilities,
    logLikelihood: 0,
    bayesianInformationCriterion: 0,
    singleRegimeBayesianInformationCriterion: 0,
    converged: true,
    iterations: 1,
    assumptions: {
      conventionsVersion: 'test',
      regimeCount: model.means.length,
      observations: 1,
      periodsPerYear: 252,
      seed: 1,
      distribution: 'normal',
      varianceFloor: 1e-12,
    },
    diagnostics: { warnings: [] },
  };
}

function expectRows(actual: number[][], expected: number[][], tolerance: number): void {
  expect(actual).toHaveLength(expected.length);
  actual.forEach((row, t) =>
    row.forEach((probability, k) =>
      expect(Math.abs(probability - expected[t]![k]!), `row ${t}, regime ${k}`).toBeLessThan(
        tolerance,
      ),
    ),
  );
}

/** Independent normal returns, from two uniforms each. */
function normalReturns(seed: number, size: number, volatility: number): number[] {
  const random = mulberry32(seed);
  return Array.from(
    { length: size },
    () =>
      volatility *
      Math.sqrt(-2 * Math.log(1 - random.next())) *
      Math.cos(2 * Math.PI * random.next()),
  );
}

describe('marketRegimeProbabilities', () => {
  it.each(golden.everyPath)('matches every path of regimes written out (%#)', (reference) => {
    const result = marketRegimeProbabilities({
      fit: fitOf(reference.model),
      returns: golden.shortReturns,
      initialProbabilities: reference.model.initialProbabilities,
    });
    expect(result.logLikelihood).toBeCloseTo(reference.logLikelihood, 10);
    expectRows(result.filteredProbabilities, reference.filteredProbabilities, 1e-12);
    expectRows(result.smoothedProbabilities, reference.smoothedProbabilities, 1e-12);
  });

  it('matches the statsmodels filter and smoother over a longer series', () => {
    const { model, observations, ...reference } = golden.statsmodels;
    const result = marketRegimeProbabilities({
      fit: fitOf(model),
      returns: golden.twoRegimeReturns.slice(0, observations),
      initialProbabilities: model.initialProbabilities,
    });
    expect(result.logLikelihood).toBeCloseTo(reference.logLikelihood, 8);
    expectRows(result.filteredProbabilities, reference.filteredProbabilities, 1e-10);
    expectRows(result.smoothedProbabilities, reference.smoothedProbabilities, 1e-10);
  });

  const fit = fitOf(golden.everyPath[0]!.model);

  it('never lets a later return change an earlier filtered row', () => {
    const before = marketRegimeProbabilities({ fit, returns: [0.001, -0.002, 0.003] });
    const after = marketRegimeProbabilities({ fit, returns: [0.001, -0.002, 0.003, -0.09] });
    expect(after.filteredProbabilities.slice(0, 3)).toEqual(before.filteredProbabilities);
    expect(after.smoothedProbabilities[2]).not.toEqual(before.smoothedProbabilities[2]);
    expect(after.smoothedProbabilities[3]).toEqual(after.filteredProbabilities[3]);
  });

  it('starts from the long-run shares and says so', () => {
    // 0.12 / (0.05 + 0.12) of the time is calm.
    const { assumptions, filteredProbabilities } = marketRegimeProbabilities({ fit, returns: [0] });
    expect(assumptions.initialProbabilities[0]).toBeCloseTo(0.12 / 0.17, 12);
    expect(filteredProbabilities[0]![0]).toBeGreaterThan(0.12 / 0.17);
  });

  it('looks one period ahead', () => {
    const { filteredProbabilities, nextProbabilities, nextVariance } = marketRegimeProbabilities({
      fit,
      returns: golden.shortReturns,
    });
    const [calm, volatile] = filteredProbabilities.at(-1)! as [number, number];
    const next = [0.95 * calm + 0.12 * volatile, 0.05 * calm + 0.88 * volatile] as const;
    expect(nextProbabilities[0]).toBeCloseTo(next[0], 12);
    expect(nextProbabilities[1]).toBeCloseTo(next[1], 12);
    const mean = next[0] * 0.001 - next[1] * 0.002;
    const secondMoment = next[0] * (0.00005 + 0.001 ** 2) + next[1] * (0.0006 + 0.002 ** 2);
    expect(nextVariance).toBeCloseTo(secondMoment - mean ** 2, 15);
  });

  it('gives a definite answer for a return too extreme for any density to represent', () => {
    const result = marketRegimeProbabilities({ fit, returns: [0.001, 5, 0.001] });
    expect(result.filteredProbabilities[1]![1]).toBe(1);
    expect(Number.isFinite(result.logLikelihood)).toBe(true);
  });

  it('needs a start when two regimes never end', () => {
    const stuck = { ...fit, transitionMatrix: [[1, 0], [0, 1]] }; // prettier-ignore
    expect(() => marketRegimeProbabilities({ fit: stuck, returns: [0.01] })).toThrow(
      /pass initialProbabilities/,
    );
    const result = marketRegimeProbabilities({
      fit: stuck,
      returns: [0.01],
      initialProbabilities: [1, 0],
    });
    expect(result.filteredProbabilities[0]).toEqual([1, 0]);
  });

  it('finds the long-run share of regimes that always swap', () => {
    const swapping = { ...fit, transitionMatrix: [[0, 1], [1, 0]] }; // prettier-ignore
    const { assumptions } = marketRegimeProbabilities({ fit: swapping, returns: [0.01] });
    expect(assumptions.initialProbabilities[0]).toBeCloseTo(0.5, 12);
  });

  it.each([
    [{ fit, returns: [] }, /one regime and one return/],
    [{ fit, returns: [0.01, Number.NaN] }, /returns\[1\]/],
    [{ returns: [0.01] }, /fit/],
    [{ fit, returns: [0.01], initialProbabilities: [0.5, 0.6] }, /initialProbabilities/],
    [{ fit, returns: [0.01], initialProbabilities: [1] }, /initialProbabilities/],
    [{ fit, returns: [0.01], initialProbabilities: [1.5, -0.5] }, /initialProbabilities/],
    [{ fit: { ...fit, transitionMatrix: [[1, 0]] }, returns: [0.01] }, /transitionMatrix/],
    [{ fit: { ...fit, transitionMatrix: [1, 2] }, returns: [0.01] }, /transitionMatrix\[0\]/],
    [{ fit: { ...fit, transitionMatrix: [null, null] }, returns: [0.01] }, /transitionMatrix\[0\]/],
    [{ fit: { ...fit, regimes: [null, null] }, returns: [0.01] }, /fit\.regimes\[0\]/],
    [
      { fit: { ...fit, regimes: [{ variance: 1 }, { variance: 1 }] }, returns: [0.01] },
      /meanReturn/,
    ],
    [{ fit: { ...fit, transitionMatrix: [[1, 0], [0.5, 0.4]] }, returns: [0.01] }, /\[1\]/], // prettier-ignore
    [
      {
        fit: { ...fit, regimes: fit.regimes.map((r) => ({ ...r, variance: 0 })) },
        returns: [0.01],
      },
      /variance/,
    ],
    [{ fit, returns: [0.01], smooth: true }, /smooth/],
  ])('refuses bad input and names the field (%#)', (input, message) => {
    const call = () =>
      marketRegimeProbabilities(input as unknown as MarketRegimeProbabilitiesInput);
    expect(call).toThrow(message);
    expect(call).toThrow(InputError);
  });
});

describe('fitMarketRegimes', () => {
  it.each([
    ['two', golden.twoRegimeReturns, golden.twoRegimeFit],
    ['three', golden.threeRegimeReturns, golden.threeRegimeFit],
  ])('finds the same %s regimes as a general-purpose optimizer', (_, returns, reference) => {
    const regimeCount = reference.means.length;
    const fit = fitMarketRegimes(returns, { regimeCount });
    expect(fit.converged).toBe(true);
    expect(fit.diagnostics.warnings).toEqual([]);
    // At least as likely as the best the optimizer found, and at the same peak.
    expect(fit.logLikelihood - reference.logLikelihood).toBeGreaterThan(-1e-6);
    expect(fit.logLikelihood - reference.logLikelihood).toBeLessThan(1e-3);
    fit.regimes.forEach((regime, k) => {
      expect(Math.abs(regime.meanReturn - reference.means[k]!)).toBeLessThan(2e-5);
      expect(regime.variance / reference.variances[k]!).toBeCloseTo(1, 2);
      expect(regime.longRunShare).toBeCloseTo(reference.longRunShares[k]!, 2);
      const leave = 1 - reference.transitionMatrix[k]![k]!;
      expect(regime.expectedDurationPeriods! * leave).toBeCloseTo(1, 1);
      reference.transitionMatrix[k]!.forEach((probability, to) =>
        expect(fit.transitionMatrix[k]![to]).toBeCloseTo(probability, 3),
      );
    });
    expect(fit.initialProbabilities[reference.firstRegime]).toBeCloseTo(1, 6);
    expect(Math.max(...fit.initialProbabilities)).toBeLessThanOrEqual(1);
    expect(fit.bayesianInformationCriterion).toBeCloseTo(reference.bayesianInformationCriterion, 2);
    expect(fit.singleRegimeBayesianInformationCriterion).toBeCloseTo(
      reference.singleRegimeBayesianInformationCriterion,
      6,
    );
  });

  const fit = fitMarketRegimes(golden.twoRegimeReturns);

  it('orders regimes from calm to volatile and annualizes on request', () => {
    expect(fit.regimes[0]!.variance).toBeLessThan(fit.regimes[1]!.variance);
    expect(fit.regimes[0]!.annualizedVolatility).toBeCloseTo(
      Math.sqrt(fit.regimes[0]!.variance * 252),
      12,
    );
    expect(fit.assumptions).toMatchObject({
      regimeCount: 2,
      periodsPerYear: 252,
      observations: 1_200,
      distribution: 'normal',
    });
    const crypto = fitMarketRegimes(golden.twoRegimeReturns, { periodsPerYear: 365 });
    expect(crypto.regimes[0]!.variance).toBe(fit.regimes[0]!.variance);
    expect(crypto.regimes[0]!.annualizedVolatility).toBeCloseTo(
      Math.sqrt(fit.regimes[0]!.variance * 365),
      12,
    );
  });

  it('agrees with its own probabilities on the returns it fitted', () => {
    const { logLikelihood } = marketRegimeProbabilities({
      fit,
      returns: golden.twoRegimeReturns,
      initialProbabilities: fit.initialProbabilities,
    });
    expect(logLikelihood).toBeCloseTo(fit.logLikelihood, 8);
  });

  it('gives the same fit for the same seed, and the same peak from another', () => {
    expect(fitMarketRegimes(golden.twoRegimeReturns)).toEqual(fit);
    const other = fitMarketRegimes(golden.twoRegimeReturns, { seed: 7 });
    expect(other.logLikelihood).toBeCloseTo(fit.logLikelihood, 4);
  });

  it('does not depend on the units of the returns', () => {
    const percent = fitMarketRegimes(golden.twoRegimeReturns.map((r) => r * 100));
    expect(percent.regimes[1]!.variance / 1e4 / fit.regimes[1]!.variance).toBeCloseTo(1, 4);
    expect(percent.transitionMatrix[0]![1]).toBeCloseTo(fit.transitionMatrix[0]![1]!, 5);
  });

  /** Three regimes that swap about every 30 days, from one seed. */
  const model: Model = {
    means: [0.0005, 0.004, -0.006],
    variances: [0.006 ** 2, 0.009 ** 2, 0.011 ** 2],
    transitionMatrix: [0, 1, 2].map((from) =>
      [0, 1, 2].map((to) => 0.05 / 3 + (from === to ? 0.95 : 0)),
    ),
    initialProbabilities: [1, 0, 0],
  };
  const sampleOf = (seed: number): number[] => {
    const draws = mulberry32(seed);
    let k = 0;
    return normalReturns(1_000 + seed, 600, 1).map((z) => {
      if (draws.next() < 0.05) k = Math.floor(draws.next() * 3);
      return model.means[k]! + Math.sqrt(model.variances[k]!) * z;
    });
  };

  it.each([25, 28, 50])(
    'is at least as likely as the regimes that made the returns, which one start misses (%i)',
    (seed) => {
      const returns = sampleOf(seed);
      const { logLikelihood } = marketRegimeProbabilities({
        fit: fitOf(model),
        returns,
        initialProbabilities: model.initialProbabilities,
      });
      const found = fitMarketRegimes(returns, { regimeCount: 3 });
      expect(found.logLikelihood).toBeGreaterThan(logLikelihood);
    },
  );

  it('draws its extra starts from the seed', () => {
    const peak = (seed: number) =>
      fitMarketRegimes(sampleOf(36), { regimeCount: 3, seed }).logLikelihood;
    expect(peak(7)).not.toBe(peak(8));
  });

  it('puts a lone crash day last, not in the calm place, and says what happened', () => {
    const returns = normalReturns(1, 1_000, 0.01);
    returns[500] = -0.07;
    const result = fitMarketRegimes(returns);
    expect(result.regimes[0]!.annualizedVolatility).toBeCloseTo(0.01 * Math.sqrt(252), 2);
    expect(result.regimes[1]!.meanReturn).toBeCloseTo(-0.07, 6);
    expect(result.diagnostics.warnings.map((w) => w.message).join()).toMatch(/one extreme return/);
    const { filteredProbabilities } = marketRegimeProbabilities({ fit: result, returns });
    expect(filteredProbabilities[499]![0]).toBeGreaterThan(0.99);
    expect(filteredProbabilities[500]![1]).toBeGreaterThan(0.99);
  });

  it('says when the search has not settled', () => {
    const result = fitMarketRegimes(normalReturns(1, 300, 0.01), { regimeCount: 4 });
    expect(result.converged).toBe(false);
    expect(result.diagnostics.warnings.map((w) => w.code)).toContain(
      'volatility.calibration_not_converged',
    );
  });

  it('warns when the returns look like prices', () => {
    const prices = normalReturns(8, 200, 0.5).map((move) => 100 + move);
    const { diagnostics } = fitMarketRegimes(prices);
    expect(diagnostics.warnings.map((w) => w.code)).toContain('input.suspicious_returns');
    const result = marketRegimeProbabilities({ fit, returns: prices });
    expect(result.diagnostics.warnings.map((w) => w.code)).toEqual(['input.suspicious_returns']);
  });

  it('warns when one normal distribution explains the returns as well', () => {
    const plain = fitMarketRegimes(normalReturns(3, 800, 0.01));
    expect(plain.diagnostics.warnings.map((w) => w.message).join()).toMatch(
      /one normal distribution explains these returns as well as 2 regimes/,
    );
    expect(plain.bayesianInformationCriterion).toBeGreaterThan(
      plain.singleRegimeBayesianInformationCriterion,
    );
  });

  it('holds a regime of identical returns at the variance floor and says so', () => {
    const halted = normalReturns(4, 400, 0.01).map((r, i) => (i % 200 < 60 ? 0 : r));
    const result = fitMarketRegimes(halted);
    expect(result.regimes[0]!.variance).toBe(result.assumptions.varianceFloor);
    const average = halted.reduce((sum, r) => sum + r, 0) / halted.length;
    const variance = halted.reduce((sum, r) => sum + (r - average) ** 2, 0) / halted.length;
    expect(result.assumptions.varianceFloor / variance).toBeCloseTo(0.0001, 10);
    expect(result.diagnostics.warnings.map((w) => w.message).join()).toMatch(/held at its floor/);
    expect(Number.isFinite(result.logLikelihood)).toBe(true);
  });

  it('warns about a regime the returns never leave', () => {
    // Calm for 300 returns, then volatile to the end.
    const shift = [...normalReturns(5, 300, 0.004), ...normalReturns(6, 300, 0.04)];
    const { regimes, diagnostics } = fitMarketRegimes(shift);
    const [calm, volatile] = [regimes[0]!, regimes[1]!];
    expect(diagnostics.warnings.map((w) => w.message).join()).toMatch(/never show one .* ending/);
    expect(calm.expectedDurationPeriods).toBeGreaterThan(200);
    expect(calm.longRunShare).toBeCloseTo(0, 6);
    expect(volatile.longRunShare).toBeCloseTo(1, 6);
    expect(
      volatile.expectedDurationPeriods === null || volatile.expectedDurationPeriods > 1e6,
    ).toBe(true);
  });

  it.each([
    [golden.shortReturns, {}, /at least 100 returns/],
    [golden.twoRegimeReturns.slice(0, 149), { regimeCount: 3 }, /at least 150 returns/],
    [golden.twoRegimeReturns, { regimeCount: 1 }, /regimeCount/],
    [golden.twoRegimeReturns, { regimeCount: 5 }, /regimeCount/],
    [golden.twoRegimeReturns, { regimeCount: 2.5 }, /regimeCount/],
    [golden.twoRegimeReturns, { periodsPerYear: 0 }, /periodsPerYear/],
    [golden.twoRegimeReturns, { regimes: 2 }, /regimes/],
    [new Array(200).fill(0.1), {}, /must vary/],
    [[...golden.twoRegimeReturns, Number.NaN], {}, /returns\[1200\]/],
    ['returns', {}, /returns/],
  ])('refuses bad input and names the field (%#)', (returns, options, message) => {
    expect(() => fitMarketRegimes(returns as number[], options as MarketRegimeFitOptions)).toThrow(
      message,
    );
  });
});
