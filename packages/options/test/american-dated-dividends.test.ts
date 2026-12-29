/**
 * American options with dated cash dividends (issue #50). The stock less the present value of the
 * dividends still to come is lognormal, and the holder exercises at the real stock price, which still
 * carries them. Every American engine is held to one independent reference.
 */
import { describe, expect, it } from 'vitest';
import { WarningCode } from '@totalfinance/core';
import { engines, market, option, type OptionPricingEngine } from '@totalfinance/options';

const DAY_MS = 86_400_000;
const YEAR_MS = 365 * DAY_MS;
const asOf = Date.UTC(2026, 11, 16, 17, 30);
/** A zoned instant, so the reference tree can put every date exactly on one of its levels. */
const at = (days: number): string => new Date(asOf + days * DAY_MS).toISOString();

interface Case {
  type: 'call' | 'put';
  strike: number;
  days: number;
  volatility: number;
  riskFreeRate: number;
  dividendYield?: number;
  dividends: { day: number; amount: number }[];
}
const SPOT = 40;

const contractOf = (c: Case, style: 'american' | 'european' = 'american') =>
  option[c.type]({ underlying: 'X', strike: c.strike, expiry: at(c.days), style });
const marketOf = (c: Case) =>
  market({
    spot: SPOT,
    riskFreeRate: c.riskFreeRate,
    dividendYield: c.dividendYield ?? 0,
    volatility: c.volatility,
    asOf,
    dividends: c.dividends.map(({ day, amount }) => ({ exDate: at(day), amount })),
  });
const priceOf = (engine: OptionPricingEngine, c: Case) =>
  engine.price({ contract: contractOf(c), market: marketOf(c) });

/**
 * Written from the model, sharing no code with the engines: a Cox–Ross–Rubinstein tree with a level
 * on every ex-date, where the holder may exercise both before and after the stock goes ex.
 */
function reference(c: Case, stepsPerDay: number): number {
  const steps = c.days * stepsPerDay;
  const dt = (c.days * DAY_MS) / YEAR_MS / steps;
  const { riskFreeRate: r, dividendYield: q = 0, strike } = c;
  const up = Math.exp(c.volatility * Math.sqrt(dt));
  const probability = (Math.exp((r - q) * dt) - 1 / up) / (up - 1 / up);
  const discount = Math.exp(-r * dt);
  const side = c.type === 'call' ? 1 : -1;
  const stillToCome = (level: number, withToday: boolean): number =>
    c.dividends.reduce((sum, { day, amount }) => {
      const wait = day * stepsPerDay - level;
      return wait > 0 || (withToday && wait === 0) ? sum + amount * Math.exp(-r * wait * dt) : sum;
    }, 0);
  const escrowed = SPOT - stillToCome(0, false);
  const values = Array.from({ length: steps + 1 }, (_, i) =>
    Math.max(0, side * (escrowed * up ** (steps - 2 * i) - strike)),
  );
  for (let level = steps - 1; level >= 0; level--) {
    const before = stillToCome(level, true) - strike;
    const after = stillToCome(level, false) - strike;
    for (let i = 0; i <= level; i++) {
      const stock = escrowed * up ** (level - 2 * i);
      values[i] = Math.max(
        discount * (probability * values[i]! + (1 - probability) * values[i + 1]!),
        side * (stock + before),
        side * (stock + after),
      );
    }
  }
  return values[0]!;
}

const ENGINES: [string, OptionPricingEngine][] = [
  ['auto', engines.auto()],
  ['auto (speed)', engines.auto({ objective: 'speed' })],
  ['Bjerksund–Stensland 1993', engines.bjerksundStensland1993()],
  ['Bjerksund–Stensland 2002', engines.bjerksundStensland2002()],
  ['Barone-Adesi–Whaley', engines.baroneAdesiWhaley()],
  ['Leisen–Reimer', engines.binomial({ variant: 'leisen-reimer', steps: 501 })],
  ['Cox–Ross–Rubinstein', engines.binomial({ steps: 401 })],
  ['Jarrow–Rudd', engines.binomial({ variant: 'jarrow-rudd', steps: 401 })],
  ['Tian', engines.binomial({ variant: 'tian', steps: 401 })],
  ['trinomial', engines.trinomial()],
  ['Crank–Nicolson', engines.finiteDifference.crankNicolson()],
];

const ISSUE_50: Case = {
  type: 'call',
  strike: 35,
  days: 45,
  volatility: 0.25,
  riskFreeRate: 0.0469,
  dividends: [{ day: 20, amount: 0.65 }],
};
const base = { volatility: 0.25, riskFreeRate: 0.045 };
const quarterly = [20, 111, 202].map((day) => ({ day, amount: 0.5 }));
const CASES: [string, Case][] = [
  ['the call of issue #50', ISSUE_50],
  ['an at-the-money call', { ...ISSUE_50, strike: 40 }],
  ['a call the day before the ex-date', { ...ISSUE_50, dividends: [{ day: 1, amount: 0.65 }] }],
  [
    'a call with three dividends',
    { ...base, type: 'call', strike: 36, days: 240, dividends: quarterly },
  ],
  [
    'a put with three dividends',
    { ...base, type: 'put', strike: 44, days: 240, dividends: quarterly },
  ],
  [
    'a deep in-the-money put just before a large dividend',
    { ...base, type: 'put', strike: 60, days: 45, dividends: [{ day: 3, amount: 2 }] },
  ],
  [
    'a call that also has a dividend yield',
    { ...ISSUE_50, dividendYield: 0.03, dividends: [{ day: 30, amount: 0.65 }] },
  ],
];

describe('American options with dated dividends', () => {
  it('prices the call of issue #50 at its exercise value before the ex-date, not the European value', () => {
    // 5.1120 is the issue's own reference, from a tree in which the stock itself drops by the cash.
    const european = option.price({
      contract: contractOf(ISSUE_50, 'european'),
      market: marketOf(ISSUE_50),
    }).value;
    expect(european).toBeCloseTo(4.672, 3);
    for (const [, engine] of ENGINES) {
      const { value } = priceOf(engine, ISSUE_50);
      expect(value).toBeGreaterThan(SPOT - ISSUE_50.strike);
      expect(Math.abs(value - 5.112)).toBeLessThan(0.015);
    }
  });

  describe.each(CASES)('%s', (_name, c) => {
    const perDay = c.days > 100 ? 12 : 60;
    // Two trees half a step apart in parity average out most of the lattice's own oscillation.
    const expected = (reference(c, perDay) + reference(c, perDay + 1)) / 2;
    it.each(ENGINES)('%s agrees with the reference', (_engine, engine) => {
      expect(Math.abs(priceOf(engine, c).value - expected)).toBeLessThan(0.005);
    });
  });

  it('waits for the dividend before exercising a deep in-the-money put', () => {
    // Exercising now hands over a $40 stock; after the ex-date it is a $38 one.
    const c: Case = {
      ...base,
      type: 'put',
      strike: 60,
      days: 45,
      dividends: [{ day: 3, amount: 2 }],
    };
    const wait = 3 / 365;
    const exerciseAfterExDate = 60 * Math.exp(-0.045 * wait) - (SPOT - 2 * Math.exp(-0.045 * wait));
    for (const [, engine] of ENGINES) {
      expect(priceOf(engine, c).value).toBeCloseTo(exerciseAfterExDate, 3);
    }
  });

  it('never prices below exercising now, and reports the Greeks of the exercised position', () => {
    // The day before a dividend worth far more than the time value: exercise now.
    const c: Case = {
      ...base,
      type: 'call',
      strike: 20,
      days: 30,
      dividends: [{ day: 0.01, amount: 1 }],
    };
    for (const [, engine] of ENGINES) {
      const { value, greeks } = priceOf(engine, { ...c, riskFreeRate: -0.01 });
      expect(value).toBeCloseTo(20, 9);
      expect(greeks).toEqual({ delta: 1, gamma: 0, theta: 0, vega: 0, rho: 0 });
    }
  });

  const repriced = (() => {
    const c: Case = { ...ISSUE_50, strike: 40 };
    const fine = engines.binomial({ variant: 'leisen-reimer', steps: 2001 });
    const value = (changes: object): number =>
      fine.price({
        contract: contractOf(c),
        market: { ...marketOf(c), ...changes },
        options: { greeks: false },
      }).value;
    const h = 0.4;
    const delta = (value({ spot: SPOT + h }) - value({ spot: SPOT - h })) / (2 * h);
    const gamma = (value({ spot: SPOT + h }) - 2 * value({}) + value({ spot: SPOT - h })) / h ** 2;
    const vega = (value({ volatility: 0.26 }) - value({ volatility: 0.24 })) / 2;
    const { riskFreeRate: r } = c;
    const rho = value({ riskFreeRate: r + 0.005 }) - value({ riskFreeRate: r - 0.005 });
    // A day later: the dates stay where they are and the valuation moves.
    const theta = value({ asOf: asOf + DAY_MS / 2 }) - value({ asOf: asOf - DAY_MS / 2 });
    return { c, delta, gamma, vega, rho, theta };
  })();
  // Crank–Nicolson bumps the volatility on a grid that resizes with it, which at the default 200 points
  // is too coarse for vega with or without dividends, so it is held to the comparison at 400.
  const forGreeks = ENGINES.map(([name, engine]): [string, OptionPricingEngine] =>
    name === 'Crank–Nicolson'
      ? [name, engines.finiteDifference.crankNicolson({ gridPoints: 400 })]
      : [name, engine],
  );
  it.each(forGreeks)('%s reports Greeks that match a re-pricing', (_name, engine) => {
    const { c, delta, gamma, vega, rho, theta } = repriced;
    const greeks = priceOf(engine, c).greeks!;
    expect(Math.abs(greeks.delta - delta)).toBeLessThan(0.004);
    expect(Math.abs(greeks.gamma - gamma)).toBeLessThan(0.004);
    expect(Math.abs(greeks.vega - vega)).toBeLessThan(0.001);
    expect(Math.abs(greeks.rho - rho)).toBeLessThan(0.002);
    expect(Math.abs(greeks.theta - theta)).toBeLessThan(0.001);
  });

  it('discloses the grid behind the closed forms and the higher-order Greeks it does not return', () => {
    const contract = contractOf(ISSUE_50);
    const dated = marketOf(ISSUE_50);
    const engine = engines.bjerksundStensland2002();
    const result = engine.price({ contract, market: dated, options: { extendedGreeks: true } });
    expect(result.diagnostics.method).toBe('dated-dividend-grid');
    expect(result.assumptions.dividendModel).toBe('discreteSchedule');
    expect(result.greeks).not.toHaveProperty('vanna');
    expect(result.diagnostics.warnings.map((w) => w.code)).toContain(
      WarningCode.GreeksUnsupportedByEngine,
    );
    // A schedule with nothing before expiry leaves the closed form and its full Greek set in place.
    const after = { ...dated, dividends: [{ exDate: at(60), amount: 0.65 }] };
    const undated = engine.price({ contract, market: after, options: { extendedGreeks: true } });
    expect(undated.diagnostics.method).toBe('bjerksund-stensland-2002');
    expect(undated.greeks).toHaveProperty('vanna');
    const { dividends: _dividends, ...none } = dated;
    expect(undated.value).toBe(engine.price({ contract, market: none }).value);
  });

  it('round-trips implied volatility', () => {
    for (const c of [
      { ...ISSUE_50, strike: 40 },
      { ...ISSUE_50, strike: 42, type: 'put' as const },
    ]) {
      const { volatility: _volatility, ...unknown } = marketOf(c);
      const price = priceOf(engines.bjerksundStensland2002(), c).value;
      const solved = option.impliedVolatility({
        contract: contractOf(c),
        market: { ...unknown, price },
      });
      expect(solved.value).toBeCloseTo(0.25, 5);
    }
  });

  it('stays finite and ordered at extreme volatility', () => {
    for (const type of ['call', 'put'] as const)
      for (const strike of [20, 40, 80]) {
        const values = [1e-4, 1e-3, 0.05, 1, 10].map(
          (volatility) =>
            priceOf(engines.bjerksundStensland2002(), { ...ISSUE_50, type, strike, volatility })
              .value,
        );
        for (const [i, value] of values.entries()) {
          expect(value).toBeGreaterThanOrEqual(i === 0 ? 0 : values[i - 1]! - 1e-6);
          expect(value).toBeLessThanOrEqual(type === 'call' ? SPOT : strike);
        }
      }
  });
});
