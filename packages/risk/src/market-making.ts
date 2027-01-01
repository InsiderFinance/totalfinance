/**
 * Inventory-aware bid and ask quotes for a market maker.
 *
 * Avellaneda, M. and Stoikov, S. (2008), "High-frequency trading in a limit order book",
 * Quantitative Finance 8(3), 217–224, equations (29) and (30).
 * See `docs/specs/trade-costs-and-position-odds.md`.
 */

import {
  CONVENTIONS_VERSION,
  type Computed,
  type QuantWarning,
  WarningCode,
  ensureKnownKeys,
  ensureNonNegative,
  ensurePositive,
  requireArgumentObject,
  requireFiniteFields,
  requireRepresentableResult,
  warning,
} from '@totalfinance/core';

/** Input for {@link marketMakingQuotes}. */
export interface MarketMakingQuotesInput {
  /** Mid price now. */
  midPrice: number;
  /** Units held now: positive long, negative short. One unit is the size you quote, such as 100 shares. */
  inventory: number;
  /** Annualized volatility of the price, as a decimal. */
  volatility: number;
  /** Years until the position must be flat, such as the rest of the session. 0 is now. */
  timeRemainingYears: number;
  /**
   * How strongly inventory moves the quotes. Must be > 0. Each unit held moves both quotes by
   * `riskAversion · (midPrice · volatility)² · timeRemainingYears`, so larger values hold less
   * inventory and earn less.
   */
  riskAversion: number;
  /**
   * How fast fills dry up as a quote moves away from the mid, per unit of price: the fill rate is
   * proportional to `exp(−fillRateDecay · distance)`. Must be > 0. Estimate it from your own fills.
   */
  fillRateDecay: number;
}

/** What {@link marketMakingQuotes} reports, in price units. */
export interface MarketMakingQuotes {
  /** The middle of the two quotes: the mid price adjusted for the inventory held. */
  reservationPrice: number;
  /** `askPrice − bidPrice`. */
  spread: number;
  bidPrice: number;
  askPrice: number;
  /** `midPrice − bidPrice`. Negative when the bid crosses the mid. */
  bidDistance: number;
  /** `askPrice − midPrice`. Negative when the ask crosses the mid. */
  askDistance: number;
}

const INPUT_KEYS = [
  'midPrice',
  'inventory',
  'volatility',
  'timeRemainingYears',
  'riskAversion',
  'fillRateDecay',
] as const;

/**
 * Avellaneda–Stoikov quotes: a bid and ask centred on a reservation price that moves away from the
 * mid as inventory builds, so the next fill is more likely to reduce the position.
 *
 * The paper states volatility in price units. This takes the library's annualized decimal and
 * converts it at the mid. The model assumes a driftless price and ignores tick size, fees and queue
 * position, so round the quotes and add fees yourself.
 *
 * @example
 * ```ts
 * import { marketMakingQuotes } from '@insiderfinance/totalfinance/risk';
 *
 * // The paper's own parameters: $2 of price volatility over the period, long 3 units.
 * const quotes = marketMakingQuotes({
 *   midPrice: 100,
 *   inventory: 3,
 *   volatility: 0.02,
 *   timeRemainingYears: 1,
 *   riskAversion: 0.1,
 *   fillRateDecay: 1.5,
 * });
 * quotes.value.reservationPrice; // 98.8: below the mid, because the dealer is long
 * quotes.value.bidPrice; // 97.95
 * quotes.value.askPrice; // 99.65, below the mid, with a warning
 * ```
 */
export function marketMakingQuotes(
  input: MarketMakingQuotesInput,
): Computed<
  MarketMakingQuotes,
  { model: 'avellaneda-stoikov-2008'; priceProcess: 'driftless-arithmetic' }
> {
  const functionName = 'marketMakingQuotes';
  requireArgumentObject(functionName, 'input', input);
  ensureKnownKeys(functionName, 'input', input, INPUT_KEYS);
  requireFiniteFields(functionName, input, INPUT_KEYS, {
    exampleCall:
      'marketMakingQuotes({ midPrice: 100, inventory: 3, volatility: 0.3, timeRemainingYears: 1 / 365, riskAversion: 0.1, fillRateDecay: 1.5 })',
    hints: { volatility: 'volatility is an annualized decimal, not a price amount.' },
  });
  const { midPrice, inventory, volatility, timeRemainingYears, riskAversion, fillRateDecay } =
    input;
  ensurePositive(midPrice, 'midPrice', functionName);
  ensureNonNegative(volatility, 'volatility', functionName);
  ensureNonNegative(timeRemainingYears, 'timeRemainingYears', functionName);
  ensurePositive(riskAversion, 'riskAversion', functionName);
  ensurePositive(fillRateDecay, 'fillRateDecay', functionName);

  const remainingVariance = (midPrice * volatility) ** 2 * timeRemainingYears;
  const reservationPrice = midPrice - inventory * riskAversion * remainingVariance;
  // (2/γ)·ln(1 + γ/k), written so that a tiny γ goes smoothly to its limit 2/k.
  const ratio = riskAversion / fillRateDecay;
  const fillSpread = (2 / fillRateDecay) * (ratio > 0 ? Math.log1p(ratio) / ratio : 1);
  const spread = riskAversion * remainingVariance + fillSpread;
  const bidPrice = reservationPrice - spread / 2;
  const askPrice = reservationPrice + spread / 2;

  const warnings: QuantWarning[] = [];
  if (bidPrice >= midPrice || askPrice <= midPrice) {
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${functionName}: the ${bidPrice >= midPrice ? 'bid is at or above' : 'ask is at or below'} the mid, so posting it would take liquidity instead of providing it.`,
        'warn',
        { midPrice, bidPrice, askPrice },
      ),
    );
  }
  if (bidPrice <= 0) {
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${functionName}: the bid is ${bidPrice}, which is not a price. Check the units of riskAversion and fillRateDecay.`,
        'warn',
        { bidPrice },
      ),
    );
  }

  return requireRepresentableResult(functionName, {
    value: {
      reservationPrice,
      spread,
      bidPrice,
      askPrice,
      bidDistance: midPrice - bidPrice,
      askDistance: askPrice - midPrice,
    },
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      model: 'avellaneda-stoikov-2008' as const,
      priceProcess: 'driftless-arithmetic' as const,
    },
    diagnostics: { warnings },
  });
}
