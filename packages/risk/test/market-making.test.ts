/** `marketMakingQuotes`: the paper's reported spreads, the inventory skew and quotes that cross. */

import { describe, expect, it } from 'vitest';
import { type MarketMakingQuotesInput, marketMakingQuotes } from '@totalfinance/risk';

/** The simulation setup in section 3.3 of the paper: $2 of price volatility over one period. */
const PAPER: MarketMakingQuotesInput = {
  midPrice: 100,
  inventory: 0,
  volatility: 0.02,
  timeRemainingYears: 1,
  riskAversion: 0.1,
  fillRateDecay: 1.5,
};

describe('marketMakingQuotes', () => {
  it.each([
    [0.1, 1.49],
    [0.01, 1.35],
    [1, 3.02],
  ])(
    'averages the spread the paper reports over the period at risk aversion %f: %f',
    (riskAversion, reported) => {
      // The paper steps through the period 0.005 at a time.
      const steps = 200;
      let total = 0;
      for (let i = 0; i < steps; i++) {
        total += marketMakingQuotes({
          ...PAPER,
          riskAversion,
          timeRemainingYears: 1 - i / steps,
        }).value.spread;
      }
      expect(Math.abs(total / steps - reported)).toBeLessThan(0.0125);
    },
  );

  it('centres both quotes on the mid with no inventory', () => {
    const { value, diagnostics, assumptions } = marketMakingQuotes(PAPER);
    expect(value.reservationPrice).toBe(100);
    expect(value.bidDistance).toBeCloseTo(value.askDistance, 12);
    expect(value.bidDistance + value.askDistance).toBeCloseTo(value.spread, 12);
    expect(diagnostics.warnings).toEqual([]);
    expect(assumptions).toMatchObject({
      model: 'avellaneda-stoikov-2008',
      priceProcess: 'driftless-arithmetic',
    });
  });

  it('moves both quotes down when long and up when short, by the same amount', () => {
    const flat = marketMakingQuotes(PAPER).value;
    const long = marketMakingQuotes({ ...PAPER, inventory: 1 }).value;
    const short = marketMakingQuotes({ ...PAPER, inventory: -1 }).value;
    expect(long.bidPrice).toBeLessThan(flat.bidPrice);
    expect(long.askPrice).toBeLessThan(flat.askPrice);
    expect(long.reservationPrice - 100).toBeCloseTo(100 - short.reservationPrice, 12);
    expect(long.spread).toBe(flat.spread); // Inventory moves the quotes and never widens them.
  });

  it('ignores inventory when no time or no volatility is left', () => {
    for (const change of [{ timeRemainingYears: 0 }, { volatility: 0 }]) {
      const { value } = marketMakingQuotes({ ...PAPER, inventory: 50, ...change });
      expect(value.reservationPrice).toBe(100);
      expect(value.spread).toBeCloseTo(20 * Math.log(1 + 0.1 / 1.5), 12);
    }
  });

  it('approaches the risk-neutral spread of 2 over the decay as risk aversion vanishes', () => {
    for (const riskAversion of [1e-9, 1e-17, Number.MIN_VALUE]) {
      const { spread } = marketMakingQuotes({ ...PAPER, riskAversion }).value;
      expect(spread).toBeCloseTo(2 / 1.5, 7);
    }
  });

  it.each([
    [10, /ask is at or below the mid/],
    [-10, /bid is at or above the mid/],
  ])('warns when inventory of %i pushes a quote across the mid', (inventory, message) => {
    const { value, diagnostics } = marketMakingQuotes({ ...PAPER, inventory });
    expect(Math.min(value.bidDistance, value.askDistance)).toBeLessThan(0);
    expect(diagnostics.warnings).toHaveLength(1);
    expect(diagnostics.warnings[0]!.message).toMatch(message);
  });

  it('warns when the bid is not a price', () => {
    const { value, diagnostics } = marketMakingQuotes({
      ...PAPER,
      riskAversion: 0.001,
      fillRateDecay: 0.001,
    });
    expect(value.bidPrice).toBeLessThan(0);
    expect(diagnostics.warnings.map((w) => w.message).join()).toMatch(/not a price/);
  });

  it.each([
    [{ ...PAPER, midPrice: 0 }, /midPrice/],
    [{ ...PAPER, inventory: undefined }, /inventory/],
    [{ ...PAPER, volatility: -0.02 }, /volatility/],
    [{ ...PAPER, timeRemainingYears: -1 }, /timeRemainingYears/],
    [{ ...PAPER, riskAversion: 0 }, /riskAversion/],
    [{ ...PAPER, fillRateDecay: 0 }, /fillRateDecay/],
    [{ ...PAPER, sigma: 2 }, /sigma/],
  ])('refuses bad input and names the field (%#)', (input, message) => {
    expect(() => marketMakingQuotes(input as MarketMakingQuotesInput)).toThrow(message);
  });
});
