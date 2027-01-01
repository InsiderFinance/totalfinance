/**
 * What a finished order cost: implementation shortfall against the price at the decision.
 *
 * Perold, A. F. (1988), "The Implementation Shortfall: Paper versus Reality", Journal of Portfolio
 * Management 14(3), 4–9. The execution + opportunity identity is equation (6) of Hendershott, Jones
 * and Menkveld (2013), "Implementation Shortfall with Transitory Price Effects".
 * See `docs/specs/trade-costs-and-position-odds.md`.
 */

import {
  CONVENTIONS_VERSION,
  type Computed,
  ErrorCode,
  InputError,
  type QuantWarning,
  WarningCode,
  ensureEnum,
  ensureFiniteWhenPresent,
  ensureKnownKeys,
  ensurePositive,
  missingFieldError,
  requireArgumentArray,
  requireArgumentObject,
  requireFiniteFields,
  requireRepresentableResult,
  warning,
} from '@totalfinance/core';

/** One execution of the order. */
export interface OrderFill {
  /** Execution price per unit. Must be > 0. */
  price: number;
  /** Units executed at that price. Must be > 0 for buys and sells alike. */
  quantity: number;
}

/** Input for {@link implementationShortfall}. */
export interface ImplementationShortfallInput {
  /** Which way the order went. Fill quantities stay positive for both. */
  side: 'buy' | 'sell';
  /**
   * Price per unit when you decided to trade. To measure against VWAP or TWAP instead, pass that
   * price here.
   */
  decisionPrice: number;
  /** Units you meant to trade, filled or not. Must be > 0. */
  orderQuantity: number;
  /** What was executed. An empty array is an order that never filled. */
  fills: readonly OrderFill[];
  /** Price per unit when the order reached the market. Splits `execution` into `delay` and `trading`. */
  arrivalPrice?: number;
  /** Price per unit when you stopped trying. Required when any quantity is unfilled. */
  closingPrice?: number;
  /** Total commissions and fees in currency (default 0). A rebate is negative. */
  fees?: number;
  /** Currency value of one point for one unit (default 1). Use 100 for US equity options. */
  multiplier?: number;
}

/** The cost of an order. Every amount is in currency and positive when it cost you money. */
export interface ImplementationShortfall {
  /** `execution + opportunity + fees`. */
  total: number;
  /** `total` in basis points of the order's value at the decision price. */
  totalBasisPoints: number;
  /** `total` per unit ordered, in price terms. */
  costPerUnit: number;
  /** Cost of trading at the fills instead of the decision price. */
  execution: number;
  /** The part of `execution` from the price moving before the order arrived. Needs `arrivalPrice`. */
  delay?: number;
  /** The part of `execution` from filling away from the arrival price. Needs `arrivalPrice`. */
  trading?: number;
  /** What the unfilled quantity would have earned. Negative when missing it helped. */
  opportunity: number;
  /** Commissions and fees as supplied. */
  fees: number;
  /** Quantity-weighted fill price, or `null` when nothing filled. */
  averageFillPrice: number | null;
  filledQuantity: number;
  unfilledQuantity: number;
}

const INPUT_KEYS = [
  'side',
  'decisionPrice',
  'orderQuantity',
  'fills',
  'arrivalPrice',
  'closingPrice',
  'fees',
  'multiplier',
] as const;

const FILL_KEYS = ['price', 'quantity'] as const;

const EXAMPLE =
  "implementationShortfall({ side: 'buy', decisionPrice: 100, orderQuantity: 500, fills: [{ price: 100.1, quantity: 500 }] })";

/** Relative slack when fill quantities are summed, so 0.1 + 0.2 fills an order for 0.3. */
const QUANTITY_TOLERANCE = 1e-9;

/**
 * Implementation shortfall: what an order cost compared with trading all of it, free, at the price
 * when you decided. A positive number is always a cost, for buys and sells.
 *
 * The missed part of a partly filled order counts too, so `closingPrice` is required when any
 * quantity is unfilled.
 *
 * @example
 * ```ts
 * import { implementationShortfall } from '@insiderfinance/totalfinance/risk';
 *
 * const cost = implementationShortfall({
 *   side: 'buy',
 *   decisionPrice: 20.035,
 *   orderQuantity: 10_000,
 *   fills: [
 *     { price: 20.05, quantity: 3_000 },
 *     { price: 20.06, quantity: 2_000 },
 *     { price: 20.08, quantity: 5_000 },
 *   ],
 * });
 * cost.value.costPerUnit; // 0.032 a share
 * cost.value.total; // 320
 * ```
 */
export function implementationShortfall(
  input: ImplementationShortfallInput,
): Computed<ImplementationShortfall, { multiplier: number; fees: number }> {
  const functionName = 'implementationShortfall';
  requireArgumentObject(functionName, 'input', input);
  ensureKnownKeys(functionName, 'input', input, INPUT_KEYS);
  ensureEnum(input.side, ['buy', 'sell'], 'side', functionName);
  requireFiniteFields(functionName, input, ['decisionPrice', 'orderQuantity'], {
    exampleCall: EXAMPLE,
  });
  const { decisionPrice, orderQuantity, arrivalPrice, closingPrice } = input;
  ensurePositive(decisionPrice, 'decisionPrice', functionName);
  ensurePositive(orderQuantity, 'orderQuantity', functionName);
  ensureFiniteWhenPresent(arrivalPrice, 'arrivalPrice', functionName);
  if (arrivalPrice !== undefined) ensurePositive(arrivalPrice, 'arrivalPrice', functionName);
  ensureFiniteWhenPresent(closingPrice, 'closingPrice', functionName);
  if (closingPrice !== undefined) ensurePositive(closingPrice, 'closingPrice', functionName);
  ensureFiniteWhenPresent(input.fees, 'fees', functionName);
  ensureFiniteWhenPresent(input.multiplier, 'multiplier', functionName);
  const fees = input.fees ?? 0;
  const multiplier = input.multiplier ?? 1;
  ensurePositive(multiplier, 'multiplier', functionName);

  requireArgumentArray(functionName, 'fills', input.fills);
  const direction = input.side === 'buy' ? 1 : -1;
  let filledQuantity = 0;
  let fillValue = 0;
  let execution = 0;
  let trading = 0;
  for (let i = 0; i < input.fills.length; i++) {
    const fill = input.fills[i]!;
    const path = `fills[${i}]`;
    requireArgumentObject(functionName, path, fill);
    ensureKnownKeys(functionName, path, fill, FILL_KEYS);
    requireFiniteFields(functionName, fill, FILL_KEYS, { exampleCall: EXAMPLE, path });
    ensurePositive(fill.price, `${path}.price`, functionName);
    ensurePositive(fill.quantity, `${path}.quantity`, functionName);
    filledQuantity += fill.quantity;
    fillValue += fill.price * fill.quantity;
    execution += direction * (fill.price - decisionPrice) * fill.quantity;
    if (arrivalPrice !== undefined) {
      trading += direction * (fill.price - arrivalPrice) * fill.quantity;
    }
  }

  const slack = QUANTITY_TOLERANCE * orderQuantity;
  if (filledQuantity > orderQuantity + slack) {
    throw new InputError(
      `${functionName}: fills add up to ${filledQuantity}, more than orderQuantity ${orderQuantity}. orderQuantity is the whole intended size, filled or not.`,
      { code: ErrorCode.InputOutOfRange, context: { filledQuantity, orderQuantity } },
    );
  }
  // The two `+ 0`s below fold the −0 a sell makes of an unchanged price.
  const shortBy = orderQuantity - filledQuantity;
  const unfilledQuantity = shortBy > slack ? shortBy : 0;
  let opportunity = 0;
  if (unfilledQuantity > 0) {
    if (closingPrice === undefined) {
      throw missingFieldError(
        functionName,
        'closingPrice',
        "implementationShortfall({ side: 'buy', decisionPrice: 100, orderQuantity: 500, fills: [], closingPrice: 101 })",
        `${unfilledQuantity} of ${orderQuantity} units are unfilled, and what missing them cost depends on the price when you stopped.`,
      );
    }
    opportunity = direction * (closingPrice - decisionPrice) * unfilledQuantity + 0;
  }

  const warnings: QuantWarning[] = [];
  if (filledQuantity === 0) {
    warnings.push(
      warning(
        WarningCode.DegenerateInput,
        `${functionName}: nothing filled, so averageFillPrice is null and the whole cost is the missed trade.`,
        'info',
      ),
    );
  }

  const executionCost = execution * multiplier;
  const opportunityCost = opportunity * multiplier;
  const total = executionCost + opportunityCost + fees;
  const orderUnits = orderQuantity * multiplier;
  return requireRepresentableResult(functionName, {
    value: {
      total,
      totalBasisPoints: (total / (decisionPrice * orderUnits)) * 10_000,
      costPerUnit: total / orderUnits,
      execution: executionCost,
      ...(arrivalPrice === undefined
        ? {}
        : {
            delay: direction * (arrivalPrice - decisionPrice) * filledQuantity * multiplier + 0,
            trading: trading * multiplier,
          }),
      opportunity: opportunityCost,
      fees,
      averageFillPrice: filledQuantity > 0 ? fillValue / filledQuantity : null,
      filledQuantity,
      unfilledQuantity,
    },
    assumptions: { conventionsVersion: CONVENTIONS_VERSION, multiplier, fees },
    diagnostics: { warnings },
  });
}
