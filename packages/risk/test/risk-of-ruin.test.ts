/** `riskOfRuin`: limits hit exactly, the two sizing rules, unreachable ruin and refusals. */

import { describe, expect, it } from 'vitest';
import { type RiskOfRuinInput, riskOfRuin } from '@totalfinance/risk';

const BASE: RiskOfRuinInput = {
  winProbability: 0.45,
  winAmount: 1.5,
  riskPerTrade: 0.02,
  sizing: 'fixed-fraction',
  tradeCount: 200,
  lossLimit: 0.2,
};

describe('riskOfRuin', () => {
  it('splits all of the probability between ruin, target and neither', () => {
    const open = riskOfRuin(BASE).value;
    expect(open).not.toHaveProperty('targetProbability');
    expect(open.ruinProbability + open.unresolvedProbability).toBeCloseTo(1, 12);
    const closed = riskOfRuin({ ...BASE, profitTarget: 0.2 }).value;
    expect(
      closed.ruinProbability + closed.targetProbability! + closed.unresolvedProbability,
    ).toBeCloseTo(1, 12);
    // A target can only take paths away from ruin, and it ends trading sooner.
    expect(closed.ruinProbability).toBeLessThan(open.ruinProbability);
    expect(closed.expectedTradeCount).toBeLessThan(open.expectedTradeCount);
  });

  it('is the chance of losing every trade when only a full losing streak reaches the limit', () => {
    const { value } = riskOfRuin({
      ...BASE,
      riskPerTrade: 0.1,
      sizing: 'fixed-amount',
      tradeCount: 5,
      lossLimit: 0.5,
    });
    expect(value.ruinProbability).toBeCloseTo(0.55 ** 5, 14);
    expect(value.consecutiveLossesToRuin).toBe(5);
    expect(value.expectedTradeCount).toBeCloseTo(5, 12);
  });

  it('counts a limit as reached when binary rounding lands a hair short of it', () => {
    // 0.1 + 0.1 + 0.1 is not 0.3 in binary, and ten 1% losses are not 10%.
    for (const [riskPerTrade, lossLimit, losses] of [
      [0.1, 0.3, 3],
      [0.01, 0.1, 10],
      [0.07, 0.49, 7],
    ] as const) {
      const input = { ...BASE, sizing: 'fixed-amount', riskPerTrade, lossLimit } as const;
      const { value } = riskOfRuin({ ...input, tradeCount: losses });
      expect(value.consecutiveLossesToRuin).toBe(losses);
      expect(value.ruinProbability).toBeCloseTo(0.55 ** losses, 14);
    }
    const compounded = riskOfRuin({
      ...BASE,
      riskPerTrade: 0.01,
      lossLimit: 1 - 0.99 ** 10,
      tradeCount: 10,
    }).value;
    expect(compounded.consecutiveLossesToRuin).toBe(10);
    expect(compounded.ruinProbability).toBeCloseTo(0.55 ** 10, 14);
  });

  it('does not count a limit that is narrowly missed', () => {
    const fiveLosses = {
      ...BASE,
      sizing: 'fixed-amount',
      riskPerTrade: 0.1,
      tradeCount: 5,
    } as const;
    expect(riskOfRuin({ ...fiveLosses, lossLimit: 0.4999 }).value.ruinProbability).toBeGreaterThan(
      0,
    );
    const missed = riskOfRuin({ ...fiveLosses, lossLimit: 0.5001 }).value;
    expect(missed.ruinProbability).toBe(0);
    expect(missed.consecutiveLossesToRuin).toBe(6);
  });

  it('never reports a probability above 1', () => {
    const { value } = riskOfRuin({
      winProbability: 0.364244454407247,
      winAmount: 0.22618089040097822,
      riskPerTrade: 0.012222496924094156,
      sizing: 'fixed-amount',
      tradeCount: 345,
      lossLimit: 0.5403091436672532,
      profitTarget: 0.49438413970376555,
    });
    expect(value.ruinProbability).toBe(1); // The raw sum is 1.0000000000000044.
  });

  it('keeps every path when capital grows past the largest double', () => {
    const { value } = riskOfRuin({
      winProbability: 0.5,
      winAmount: 1e308,
      riskPerTrade: 1,
      sizing: 'fixed-amount',
      tradeCount: 3,
      lossLimit: 1,
    });
    expect(value.ruinProbability + value.unresolvedProbability).toBe(1);
  });

  it('needs more losses in a row when bets shrink with the account', () => {
    const shrinking = riskOfRuin(BASE).value;
    const constant = riskOfRuin({ ...BASE, sizing: 'fixed-amount' }).value;
    expect(constant.consecutiveLossesToRuin).toBe(10);
    expect(shrinking.consecutiveLossesToRuin).toBe(12); // 0.98^11 = 0.801, 0.98^12 = 0.785
    expect(shrinking.ruinProbability).toBeLessThan(constant.ruinProbability);
  });

  it('rises with bet size and with the number of trades', () => {
    const ruin = (change: Partial<RiskOfRuinInput>) =>
      riskOfRuin({ ...BASE, ...change }).value.ruinProbability;
    expect(ruin({ riskPerTrade: 0.01 })).toBeLessThan(ruin({}));
    expect(ruin({ riskPerTrade: 0.05 })).toBeGreaterThan(ruin({}));
    expect(ruin({ tradeCount: 50 })).toBeLessThan(ruin({}));
    expect(ruin({ tradeCount: 1_000 })).toBeGreaterThan(ruin({}));
  });

  it('says ruin is out of reach when a fraction of what is left can never take it all', () => {
    const { value, diagnostics } = riskOfRuin({ ...BASE, lossLimit: 1 });
    expect(value.ruinProbability).toBe(0);
    expect(value.consecutiveLossesToRuin).toBeNull();
    expect(value.expectedTradeCount).toBe(200);
    expect(diagnostics.warnings).toHaveLength(1);
    expect(diagnostics.warnings[0]!.message).toMatch(/never loses everything/);
  });

  it('is ruined by the first loss when the whole account is bet', () => {
    for (const sizing of ['fixed-fraction', 'fixed-amount'] as const) {
      const { value } = riskOfRuin({
        ...BASE,
        winAmount: 1,
        riskPerTrade: 1,
        sizing,
        lossLimit: 1,
        tradeCount: 1,
      });
      expect(value.ruinProbability).toBeCloseTo(0.55, 14);
      expect(value.consecutiveLossesToRuin).toBe(1);
    }
  });

  it('stops counting trades once both limits have taken every path', () => {
    const { value } = riskOfRuin({
      ...BASE,
      winAmount: 1,
      riskPerTrade: 0.5,
      sizing: 'fixed-amount',
      lossLimit: 0.5,
      profitTarget: 0.5,
      tradeCount: 10_000,
    });
    expect(value.ruinProbability).toBeCloseTo(0.55, 14);
    expect(value.targetProbability).toBeCloseTo(0.45, 14);
    expect(value.unresolvedProbability).toBe(0);
    expect(value.expectedTradeCount).toBe(1);
  });

  it('stays a probability over the longest horizon it accepts', () => {
    const { value } = riskOfRuin({ ...BASE, riskPerTrade: 0.001, tradeCount: 10_000 });
    expect(value.ruinProbability).toBeGreaterThanOrEqual(0);
    expect(value.ruinProbability).toBeLessThanOrEqual(1);
    expect(value.ruinProbability + value.unresolvedProbability).toBeCloseTo(1, 10);
  });

  it.each([
    [{ ...BASE, winProbability: 0 }, /winProbability/],
    [{ ...BASE, winProbability: 1 }, /winProbability/],
    [{ ...BASE, winProbability: 45 }, /winProbability/],
    [{ ...BASE, winAmount: 0 }, /winAmount/],
    [{ ...BASE, riskPerTrade: 1.5 }, /riskPerTrade/],
    [{ ...BASE, sizing: undefined }, /sizing/],
    [{ ...BASE, sizing: 'compounding' }, /sizing/],
    [{ ...BASE, tradeCount: 10.5 }, /tradeCount/],
    [{ ...BASE, tradeCount: 0 }, /tradeCount/],
    [{ ...BASE, tradeCount: 10_001 }, /10,000/],
    [{ ...BASE, lossLimit: 0 }, /lossLimit/],
    [{ ...BASE, lossLimit: 20 }, /lossLimit/],
    [{ ...BASE, profitTarget: 0 }, /profitTarget/],
    [{ ...BASE, lossAmount: 1 }, /lossAmount/],
  ])('refuses bad input and names the field (%#)', (input, message) => {
    expect(() => riskOfRuin(input as RiskOfRuinInput)).toThrow(message);
  });
});
