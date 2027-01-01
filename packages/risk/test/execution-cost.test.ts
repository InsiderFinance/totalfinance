/** `implementationShortfall`: the cost identity, its split, its signs and everything it refuses. */

import { describe, expect, it } from 'vitest';
import { type ImplementationShortfallInput, implementationShortfall } from '@totalfinance/risk';

const PARTIAL: ImplementationShortfallInput = {
  side: 'buy',
  decisionPrice: 10,
  orderQuantity: 1_000,
  fills: [{ price: 10.07, quantity: 700 }],
  arrivalPrice: 10.05,
  closingPrice: 10.08,
  fees: 14,
};

const thrown = (input: unknown): string => {
  try {
    implementationShortfall(input as ImplementationShortfallInput);
  } catch (error) {
    return `${(error as { code: string }).code} ${(error as Error).message}`;
  }
  return 'did not throw';
};

describe('implementationShortfall', () => {
  it('splits a partly filled order into delay, trading, the missed part and fees', () => {
    // By hand: 700 × 0.05, 700 × 0.02, 300 × 0.08 and the fee, on a $10,000 order.
    const { value, assumptions, diagnostics } = implementationShortfall(PARTIAL);
    expect(value.delay).toBeCloseTo(35, 9);
    expect(value.trading).toBeCloseTo(14, 9);
    expect(value.execution).toBeCloseTo(49, 9);
    expect(value.opportunity).toBeCloseTo(24, 9);
    expect(value.fees).toBe(14);
    expect(value.total).toBeCloseTo(87, 9);
    expect(value.totalBasisPoints).toBeCloseTo(87, 9);
    expect(value.costPerUnit).toBeCloseTo(0.087, 12);
    expect(value.averageFillPrice).toBeCloseTo(10.07, 12);
    expect(value.filledQuantity).toBe(700);
    expect(value.unfilledQuantity).toBe(300);
    expect(assumptions).toMatchObject({ multiplier: 1, fees: 14 });
    expect(diagnostics.warnings).toEqual([]);
  });

  it('splits a sell of option contracts filled at two prices', () => {
    // By hand, × 100: 7 × 0.05; 4 × 0.05 and 3 × 0.15; 3 × 0.30; plus $7, on a $2,500 order.
    const { value } = implementationShortfall({
      side: 'sell',
      decisionPrice: 2.5,
      orderQuantity: 10,
      fills: [
        { price: 2.4, quantity: 4 },
        { price: 2.3, quantity: 3 },
      ],
      arrivalPrice: 2.45,
      closingPrice: 2.2,
      fees: 7,
      multiplier: 100,
    });
    expect(value.delay).toBeCloseTo(35, 9);
    expect(value.trading).toBeCloseTo(65, 9);
    expect(value.execution).toBeCloseTo(100, 9);
    expect(value.opportunity).toBeCloseTo(90, 9);
    expect(value.total).toBeCloseTo(197, 9);
    expect(value.totalBasisPoints).toBeCloseTo(788, 9);
    expect(value.averageFillPrice).toBeCloseTo(16.5 / 7, 12);
  });

  it('leaves delay and trading out when the arrival price is unknown', () => {
    const { arrivalPrice: _, ...input } = PARTIAL;
    const { value } = implementationShortfall(input);
    expect(value).not.toHaveProperty('delay');
    expect(value).not.toHaveProperty('trading');
    expect(value.total).toBeCloseTo(87, 9);
  });

  it('is a cost when a sell fills low and a gain when it fills high', () => {
    const sell = (price: number) =>
      implementationShortfall({
        side: 'sell',
        decisionPrice: 50,
        orderQuantity: 100,
        fills: [{ price, quantity: 100 }],
      }).value.total;
    expect(sell(49.9)).toBeCloseTo(10, 9);
    expect(sell(50.1)).toBeCloseTo(-10, 9);
  });

  it('counts a missed trade that would have lost money as a gain', () => {
    const { value } = implementationShortfall({
      side: 'buy',
      decisionPrice: 20,
      orderQuantity: 100,
      fills: [],
      closingPrice: 19,
    });
    expect(value.opportunity).toBeCloseTo(-100, 9);
    expect(value.total).toBeCloseTo(-100, 9);
  });

  it('reports an order that never filled, with no average price', () => {
    const { value, diagnostics } = implementationShortfall({
      side: 'sell',
      decisionPrice: 20,
      orderQuantity: 100,
      fills: [],
      arrivalPrice: 19.9,
      closingPrice: 18,
    });
    expect(value.averageFillPrice).toBeNull();
    expect(value.filledQuantity).toBe(0);
    expect(value.execution).toBeCloseTo(0, 12);
    expect(value.delay).toBeCloseTo(0, 12);
    expect(value.total).toBeCloseTo(200, 9);
    expect(diagnostics.warnings.map((w) => w.code)).toEqual(['input.degenerate']);
  });

  it('scales currency amounts, and nothing else, by the contract multiplier', () => {
    const order = {
      side: 'buy',
      decisionPrice: 2.5,
      orderQuantity: 10,
      fills: [{ price: 2.55, quantity: 10 }],
    } as const;
    const shares = implementationShortfall(order).value;
    const contracts = implementationShortfall({ ...order, multiplier: 100 }).value;
    expect(contracts.total).toBeCloseTo(100 * shares.total, 9);
    expect(contracts.totalBasisPoints).toBeCloseTo(shares.totalBasisPoints, 9);
    expect(contracts.costPerUnit).toBeCloseTo(shares.costPerUnit, 12);
  });

  it('never returns a negative zero', () => {
    const { value } = implementationShortfall({
      side: 'sell',
      decisionPrice: 20,
      orderQuantity: 100,
      fills: [{ price: 20, quantity: 50 }],
      arrivalPrice: 20,
      closingPrice: 20,
    });
    for (const amount of [value.total, value.execution, value.opportunity, value.delay]) {
      expect(amount).toBe(0); // toBe tells 0 from -0.
    }
  });

  it('treats fills that add up to the order within rounding as complete', () => {
    const { value } = implementationShortfall({
      side: 'buy',
      decisionPrice: 30_000,
      orderQuantity: 0.3,
      fills: [
        { price: 30_010, quantity: 0.1 },
        { price: 30_020, quantity: 0.2 },
      ],
    });
    expect(value.unfilledQuantity).toBe(0);
    expect(value.opportunity).toBe(0);
  });

  it('asks for the closing price only when something is unfilled', () => {
    const { closingPrice: _, ...input } = PARTIAL;
    expect(thrown(input)).toMatch(/^input\.missing_field .*closingPrice is required/s);
    expect(thrown(input)).toContain('300 of 1000 units are unfilled');
    expect(thrown({ ...input, orderQuantity: 700 })).toBe('did not throw');
  });

  it('refuses fills larger than the order', () => {
    expect(thrown({ ...PARTIAL, orderQuantity: 600 })).toMatch(
      /^input\.out_of_range .*fills add up to 700/,
    );
  });

  it.each([
    [{ ...PARTIAL, side: 'long' }, /side/],
    [{ ...PARTIAL, decisionPrice: 0 }, /decisionPrice/],
    [{ ...PARTIAL, decisionPrice: -10 }, /decisionPrice/],
    [{ ...PARTIAL, orderQuantity: -1_000 }, /orderQuantity/],
    [{ ...PARTIAL, arrivalPrice: 0 }, /arrivalPrice/],
    [{ ...PARTIAL, closingPrice: Number.NaN }, /closingPrice/],
    [{ ...PARTIAL, multiplier: 0 }, /multiplier/],
    [{ ...PARTIAL, fees: '14' }, /fees/],
    [{ ...PARTIAL, fills: undefined }, /fills/],
    [{ ...PARTIAL, fills: [{ price: 10.07, quantity: -700 }] }, /fills\[0\]\.quantity/],
    [{ ...PARTIAL, fills: [{ price: 10.07 }] }, /quantity is required|fills\[0\]/],
    [{ ...PARTIAL, fills: [{ price: 10.07, quantity: 700, size: 1 }] }, /size/],
    [{ ...PARTIAL, closePrice: 10.08 }, /closePrice/],
  ])('refuses bad input and names the field (%#)', (input, message) => {
    expect(thrown(input)).toMatch(/^input\./);
    expect(thrown(input)).toMatch(message);
  });

  it('keeps basis points right when the order value alone would overflow', () => {
    const { value } = implementationShortfall({
      side: 'buy',
      decisionPrice: 1e200,
      orderQuantity: 1e100,
      fills: [{ price: 1.01e200, quantity: 1e100 }],
      multiplier: 1e8,
    });
    expect(value.totalBasisPoints).toBeCloseTo(100, 9);
  });

  it('refuses amounts too large to represent instead of returning Infinity', () => {
    expect(
      thrown({
        side: 'buy',
        decisionPrice: 1e200,
        orderQuantity: 1e200,
        fills: [{ price: 2e200, quantity: 1e200 }],
      }),
    ).toMatch(/^input\.out_of_range/);
  });
});
