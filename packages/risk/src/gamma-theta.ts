/**
 * The move that makes gamma pay for theta, from a position's own Greeks.
 *
 * Over a short time a delta-hedged position earns `Θ·Δt + ½·Γ·ΔS²` (Hull, "Options, Futures, and
 * Other Derivatives", The Greek Letters). Setting that to zero gives the breakeven move.
 * See `docs/specs/trade-costs-and-position-odds.md`.
 */

import {
  CONVENTIONS_VERSION,
  type Computed,
  type QuantWarning,
  WarningCode,
  ensureFiniteWhenPresent,
  ensureKnownKeys,
  ensureNonNegative,
  ensurePositive,
  requireArgumentObject,
  requireFiniteFields,
  requireRepresentableResult,
  warning,
} from '@totalfinance/core';

/** Calendar days in a year, the basis theta is quoted on (ACT/365F). */
const DAYS_PER_YEAR = 365;

/** Input for {@link gammaThetaBreakeven}. */
export interface GammaThetaBreakevenInput {
  /** Current price of the underlying. */
  spot: number;
  /** Change in delta per $1 of spot. Per share or for the whole position. */
  gamma: number;
  /**
   * Change in value per **calendar day**, on the same basis as `gamma`. Negative when you pay it.
   * Price with a zero rate and no dividends to leave interest out: see {@link gammaThetaBreakeven}.
   */
  theta: number;
  /** Calendar days held between hedges (default 1). Use 3 from Friday's close to Monday's. */
  holdingDays?: number;
  /**
   * Annualized volatility you expect, as a decimal. Adds `expectedPnl`, which spreads it evenly over
   * the 365 days theta is quoted on, weekends included.
   */
  realizedVolatility?: number;
}

/** What {@link gammaThetaBreakeven} reports. */
export interface GammaThetaBreakeven {
  /** Move in spot, up or down, at which gamma exactly pays for theta. `null` when none does. */
  breakevenMove: number | null;
  /** `breakevenMove` as a fraction of spot. */
  breakevenMoveFraction: number | null;
  /** Annualized volatility at which the position breaks even on average, as a decimal. */
  breakevenVolatility: number | null;
  /**
   * Which side of the breakeven makes money. Long gamma wants a bigger move, short gamma a smaller one.
   * `null` when neither side can.
   */
  profitsWhen: 'realized-above-breakeven' | 'realized-below-breakeven' | null;
  /**
   * Average P&L over `holdingDays` if spot moves at `realizedVolatility`, in the currency and basis
   * of the Greeks. Present only when `realizedVolatility` is supplied.
   */
  expectedPnl?: number;
}

const INPUT_KEYS = ['spot', 'gamma', 'theta', 'holdingDays', 'realizedVolatility'] as const;

/**
 * How far spot must move before gamma pays for theta, for a delta-hedged position.
 *
 * Takes the Greeks a pricer or `Position.greeks()` already reports, so it works for a whole
 * multi-leg position as well as one option. For one European option with a zero interest rate and no
 * dividends, `breakevenVolatility` is its implied volatility.
 *
 * Interest is left out, and a pricer's theta includes some. At a 4.5% rate, a 30-day at-the-money
 * option priced at 30% volatility gives 31.6% from the call and 28.3% from the put. Deep and
 * long-dated options differ more. To remove the gap, take both Greeks from a price with
 * `riskFreeRate: 0` and no dividend yield.
 *
 * This is a local approximation. It also ignores vega, higher-order Greeks and the change in gamma
 * as spot moves, so keep `holdingDays` short.
 *
 * @example
 * ```ts
 * import { gammaThetaBreakeven } from '@insiderfinance/totalfinance/risk';
 *
 * const today = gammaThetaBreakeven({
 *   spot: 100,
 *   gamma: 0.04,
 *   theta: -0.05,
 *   realizedVolatility: 0.35,
 * });
 * today.value.breakevenMove; // 1.58: the stock must move $1.58 to pay for the day
 * today.value.breakevenVolatility; // 0.302
 * today.value.expectedPnl; // 0.017 a share a day at 35% realized volatility
 * ```
 */
export function gammaThetaBreakeven(
  input: GammaThetaBreakevenInput,
): Computed<
  GammaThetaBreakeven,
  { holdingDays: number; daysPerYear: number; hedge: 'delta-neutral' }
> {
  const functionName = 'gammaThetaBreakeven';
  requireArgumentObject(functionName, 'input', input);
  ensureKnownKeys(functionName, 'input', input, INPUT_KEYS);
  requireFiniteFields(functionName, input, ['spot', 'gamma', 'theta'], {
    exampleCall: 'gammaThetaBreakeven({ spot: 100, gamma: 0.04, theta: -0.05 })',
    hints: { theta: 'theta is per calendar day, the unit every TotalFinance pricer reports.' },
  });
  const { spot, gamma, theta, realizedVolatility } = input;
  ensurePositive(spot, 'spot', functionName);
  ensureFiniteWhenPresent(input.holdingDays, 'holdingDays', functionName);
  const holdingDays = input.holdingDays ?? 1;
  ensurePositive(holdingDays, 'holdingDays', functionName);
  ensureFiniteWhenPresent(realizedVolatility, 'realizedVolatility', functionName);
  if (realizedVolatility !== undefined) {
    ensureNonNegative(realizedVolatility, 'realizedVolatility', functionName);
  }

  const warnings: QuantWarning[] = [];
  let breakevenMove: number | null = null;
  let breakevenVolatility: number | null = null;
  let profitsWhen: GammaThetaBreakeven['profitsWhen'] = null;
  if (gamma !== 0 && (theta === 0 || gamma > 0 !== theta > 0)) {
    // Squared move per calendar day at which ½·Γ·ΔS² cancels one day of theta.
    const dailySquaredMove = Math.abs((2 * theta) / gamma);
    breakevenMove = Math.sqrt(dailySquaredMove * holdingDays);
    breakevenVolatility = Math.sqrt(dailySquaredMove * DAYS_PER_YEAR) / spot;
    if (gamma > 0) profitsWhen = 'realized-above-breakeven';
    else if (theta > 0) profitsWhen = 'realized-below-breakeven';
  }
  if (profitsWhen === null) {
    let reason = `gamma is ${gamma} and theta is ${theta}, so any move loses money and standing still earns none`;
    if (gamma === 0) reason = 'gamma is 0, so no move can offset theta';
    else if (gamma > 0)
      reason = 'gamma and theta are both positive, so the position gains either way';
    else if (theta < 0)
      reason = 'gamma and theta are both negative, so the position loses either way';
    warnings.push(
      warning(
        WarningCode.DegenerateInput,
        `${functionName}: ${reason}. No breakeven separates profit from loss.`,
        'info',
        { gamma, theta },
      ),
    );
  }

  return requireRepresentableResult(functionName, {
    value: {
      breakevenMove,
      breakevenMoveFraction: breakevenMove === null ? null : breakevenMove / spot,
      breakevenVolatility,
      profitsWhen,
      ...(realizedVolatility === undefined
        ? {}
        : {
            expectedPnl:
              holdingDays *
              (theta + (0.5 * gamma * (spot * realizedVolatility) ** 2) / DAYS_PER_YEAR),
          }),
    },
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      holdingDays,
      daysPerYear: DAYS_PER_YEAR,
      hedge: 'delta-neutral' as const,
    },
    diagnostics: { warnings },
  });
}
