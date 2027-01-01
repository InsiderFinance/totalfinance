/**
 * The trade-cost, gamma/theta, risk-of-ruin and market-maker functions against values computed
 * outside this library by `tools/golden/generate_trade_risk.py`: exact fractions, every path
 * enumerated, a full option repricing and 50-digit decimals.
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  type GammaThetaBreakevenInput,
  type ImplementationShortfallInput,
  type MarketMakingQuotesInput,
  type RiskOfRuinInput,
  gammaThetaBreakeven,
  implementationShortfall,
  marketMakingQuotes,
  riskOfRuin,
} from '@totalfinance/risk';

type Values = Record<string, number>;
interface Golden {
  implementationShortfall: {
    name: string;
    source: string;
    input: ImplementationShortfallInput;
    value: Values;
  }[];
  gammaThetaBreakeven: {
    input: GammaThetaBreakevenInput;
    pricedAtVolatility: number;
    averageHedgedProfit: number;
  }[];
  riskOfRuinPaths: { input: RiskOfRuinInput; value: Values }[];
  riskOfRuinClassical: {
    winProbability: number;
    startingUnits: number;
    goalUnits: number;
    ruinProbability: number;
    expectedTradeCount: number;
  }[];
  marketMakingQuotes: { input: MarketMakingQuotesInput; value: Values }[];
}

const golden = JSON.parse(
  readFileSync(new URL('./fixtures/trade-risk-golden.json', import.meta.url), 'utf8'),
) as Golden;

/** Every expected field, to within `relative` of its own size. */
function expectValues(actual: object, expected: Values, relative: number): void {
  for (const [field, value] of Object.entries(expected)) {
    const got = (actual as Values)[field]!;
    expect(Math.abs(got - value), `${field}: got ${got}, expected ${value}`).toBeLessThanOrEqual(
      relative * Math.max(Math.abs(value), 1e-6),
    );
  }
}

describe('implementationShortfall reference values', () => {
  it.each(golden.implementationShortfall)('$name', ({ input, value }) => {
    expectValues(implementationShortfall(input).value, value, 1e-10);
  });
});

describe('gammaThetaBreakeven reference values', () => {
  it.each(golden.gammaThetaBreakeven)(
    'recovers the $pricedAtVolatility volatility an option on $input.spot was priced at',
    ({ input, pricedAtVolatility }) => {
      const { value } = gammaThetaBreakeven(input);
      expectValues(value, { breakevenVolatility: pricedAtVolatility }, 1e-12);
    },
  );

  it.each(golden.gammaThetaBreakeven)(
    'agrees with the average profit of a repriced, delta-hedged option on $input.spot',
    ({ input, averageHedgedProfit }) => {
      // The estimate is local and the repricing is exact, so they agree to a few percent, not to
      // the last digit.
      expectValues(gammaThetaBreakeven(input).value, { expectedPnl: averageHedgedProfit }, 0.03);
    },
  );
});

describe('riskOfRuin reference values', () => {
  it.each(golden.riskOfRuinPaths)(
    'matches every path of $input.tradeCount $input.sizing trades',
    ({ input, value }) => {
      expectValues(riskOfRuin(input).value, value, 1e-12);
    },
  );

  it.each(golden.riskOfRuinClassical)(
    "matches Feller's closed form: $startingUnits units, goal $goalUnits, win rate $winProbability",
    ({ winProbability, startingUnits, goalUnits, ruinProbability, expectedTradeCount }) => {
      const { value } = riskOfRuin({
        winProbability,
        winAmount: 1,
        riskPerTrade: 1 / startingUnits,
        sizing: 'fixed-amount',
        // Long enough that no probability is left undecided.
        tradeCount: 5_000,
        lossLimit: 1,
        profitTarget: (goalUnits - startingUnits) / startingUnits,
      });
      expect(value.unresolvedProbability).toBeLessThan(1e-12);
      expectValues(value, { ruinProbability, expectedTradeCount }, 1e-10);
    },
  );
});

describe('marketMakingQuotes reference values', () => {
  it.each(golden.marketMakingQuotes)(
    'matches the published equations for inventory $input.inventory at aversion $input.riskAversion',
    ({ input, value }) => {
      expectValues(marketMakingQuotes(input).value, value, 1e-13);
    },
  );
});
