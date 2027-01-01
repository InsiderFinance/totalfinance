/** `gammaThetaBreakeven`: units, signs, scaling and the positions that have no breakeven. */

import { describe, expect, it } from 'vitest';
import { blackScholes } from '@totalfinance/options';
import { type GammaThetaBreakevenInput, gammaThetaBreakeven } from '@totalfinance/risk';

const LONG: GammaThetaBreakevenInput = { spot: 100, gamma: 0.04, theta: -0.05 };

describe('gammaThetaBreakeven', () => {
  it('finds the move where half gamma times the squared move equals theta', () => {
    const { value, assumptions, diagnostics } = gammaThetaBreakeven(LONG);
    expect(value.breakevenMove).toBeCloseTo(Math.sqrt(2.5), 12);
    expect(0.5 * 0.04 * value.breakevenMove! ** 2).toBeCloseTo(0.05, 12);
    expect(value.breakevenMoveFraction).toBeCloseTo(Math.sqrt(2.5) / 100, 12);
    expect(value.profitsWhen).toBe('realized-above-breakeven');
    expect(value).not.toHaveProperty('expectedPnl');
    const dearer = gammaThetaBreakeven({ ...LONG, spot: 400 }).value;
    expect(dearer.breakevenMove).toBe(value.breakevenMove);
    expect(dearer.breakevenMoveFraction).toBeCloseTo(Math.sqrt(2.5) / 400, 12);
    expect(assumptions).toMatchObject({ holdingDays: 1, daysPerYear: 365, hedge: 'delta-neutral' });
    expect(diagnostics.warnings).toEqual([]);
  });

  it('reports the volatility that earns nothing on average', () => {
    const { breakevenVolatility } = gammaThetaBreakeven(LONG).value;
    const even = gammaThetaBreakeven({ ...LONG, realizedVolatility: breakevenVolatility! });
    expect(even.value.expectedPnl).toBeCloseTo(0, 14);
  });

  it('reproduces the −10,000-gamma position in Hull: a $2 move costs about $20,000', () => {
    // With theta of +20,000 a day, $2 is exactly the breakeven for the short-gamma side.
    const { value } = gammaThetaBreakeven({ spot: 100, gamma: -10_000, theta: 20_000 });
    expect(value.breakevenMove).toBeCloseTo(2, 12);
    expect(value.profitsWhen).toBe('realized-below-breakeven');
  });

  it('gives the same breakeven per share and for a whole position', () => {
    const position = gammaThetaBreakeven({
      spot: 100,
      gamma: -4_000,
      theta: 5_000,
      realizedVolatility: 0.2,
    }).value;
    const share = gammaThetaBreakeven({ ...LONG, realizedVolatility: 0.2 }).value;
    expect(position.breakevenVolatility).toBeCloseTo(share.breakevenVolatility!, 12);
    expect(position.expectedPnl).toBeCloseTo(-100_000 * share.expectedPnl!, 8);
  });

  it('grows the move with the square root of the days held, and leaves the volatility alone', () => {
    const day = gammaThetaBreakeven({ ...LONG, realizedVolatility: 0.35 }).value;
    const weekend = gammaThetaBreakeven({
      ...LONG,
      holdingDays: 3,
      realizedVolatility: 0.35,
    }).value;
    expect(weekend.breakevenMove).toBeCloseTo(day.breakevenMove! * Math.sqrt(3), 12);
    expect(weekend.breakevenVolatility).toBe(day.breakevenVolatility);
    expect(weekend.expectedPnl).toBeCloseTo(3 * day.expectedPnl!, 12);
  });

  it('takes Greeks straight from the library pricer and returns its volatility', () => {
    const { gamma, theta } = blackScholes.greeks({
      type: 'call',
      spot: 100,
      strike: 105,
      timeToExpiryYears: 0.2,
      riskFreeRate: 0,
      dividendYield: 0,
      volatility: 0.42,
    });
    const { breakevenVolatility } = gammaThetaBreakeven({ spot: 100, gamma, theta }).value;
    expect(breakevenVolatility).toBeCloseTo(0.42, 10);
  });

  it('needs no move at all when theta is zero', () => {
    const { value, diagnostics } = gammaThetaBreakeven({ spot: 100, gamma: 0.04, theta: 0 });
    expect(value.breakevenMove).toBe(0);
    expect(value.breakevenVolatility).toBe(0);
    expect(value.profitsWhen).toBe('realized-above-breakeven');
    expect(diagnostics.warnings).toEqual([]);
  });

  it.each([
    ['zero gamma', { gamma: 0, theta: -0.05 }, /gamma is 0/],
    ['both positive', { gamma: 0.04, theta: 0.05 }, /gains either way/],
    ['both negative', { gamma: -0.04, theta: -0.05 }, /loses either way/],
  ])('has no breakeven with %s, and says why', (_, greeks, message) => {
    const { value, diagnostics } = gammaThetaBreakeven({
      spot: 100,
      ...greeks,
      realizedVolatility: 0.3,
    });
    expect(value.breakevenMove).toBeNull();
    expect(value.breakevenMoveFraction).toBeNull();
    expect(value.breakevenVolatility).toBeNull();
    expect(value.profitsWhen).toBeNull();
    // The average P&L does not need a breakeven.
    expect(value.expectedPnl).toBeCloseTo(greeks.theta + (0.5 * greeks.gamma * 900) / 365, 12);
    expect(diagnostics.warnings).toHaveLength(1);
    expect(diagnostics.warnings[0]!.message).toMatch(message);
  });

  it('never says a short-gamma position that earns no theta can profit', () => {
    const { value, diagnostics } = gammaThetaBreakeven({ spot: 100, gamma: -0.04, theta: 0 });
    expect(value.breakevenMove).toBe(0);
    expect(value.profitsWhen).toBeNull();
    expect(diagnostics.warnings[0]!.message).toMatch(/any move loses money/);
  });

  it('includes the interest in theta when rates are not zero, as documented', () => {
    const at = (type: 'call' | 'put') => {
      const { gamma, theta } = blackScholes.greeks({
        type,
        spot: 100,
        strike: 100,
        timeToExpiryYears: 30 / 365,
        riskFreeRate: 0.045,
        volatility: 0.3,
      });
      return gammaThetaBreakeven({ spot: 100, gamma, theta }).value.breakevenVolatility;
    };
    expect(at('call')).toBeCloseTo(0.316, 3);
    expect(at('put')).toBeCloseTo(0.283, 3);
  });

  it.each([
    [{ gamma: 0.04, theta: -0.05 }, /spot/],
    [{ ...LONG, spot: 0 }, /spot/],
    [{ ...LONG, theta: undefined }, /theta/],
    [{ ...LONG, holdingDays: 0 }, /holdingDays/],
    [{ ...LONG, realizedVolatility: -0.2 }, /realizedVolatility/],
    [{ ...LONG, realizedVolatility: Number.POSITIVE_INFINITY }, /realizedVolatility/],
    [{ ...LONG, days: 3 }, /days/],
  ])('refuses bad input and names the field (%#)', (input, message) => {
    expect(() => gammaThetaBreakeven(input as GammaThetaBreakevenInput)).toThrow(message);
  });
});
