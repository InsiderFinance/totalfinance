/**
 * The odds of hitting a loss limit, and optionally a profit target first, over a number of trades.
 *
 * The classical ruin problem (Feller, "An Introduction to Probability Theory and Its Applications",
 * volume I, 3rd edition, chapter XIV) with a payoff ratio, a finite number of trades and either
 * fixed or compounding bets. See `docs/specs/trade-costs-and-position-odds.md`.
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
  requireArgumentObject,
  requireFiniteFields,
  requireRepresentableResult,
  warning,
} from '@totalfinance/core';

/** Work grows with the square of the trade count; 10,000 trades is about 50 million steps. */
const MAX_TRADE_COUNT = 10_000;

/** A limit counts as touched within this share of its own size, so ten 1% losses reach a 10% limit. */
const LIMIT_TOLERANCE = 1e-9;

/** Input for {@link riskOfRuin}. */
export interface RiskOfRuinInput {
  /** Probability that one trade wins, in (0, 1). */
  winProbability: number;
  /** Gain per unit risked on a win: 2 means a winner makes twice what a loser loses. Must be > 0. */
  winAmount: number;
  /** Fraction of capital lost on a losing trade, in (0, 1]: 0.01 risks 1%. */
  riskPerTrade: number;
  /**
   * What `riskPerTrade` is a fraction of: `'fixed-fraction'` current capital, so bets shrink as you
   * lose, or `'fixed-amount'` starting capital, so every bet is the same size.
   */
  sizing: 'fixed-fraction' | 'fixed-amount';
  /** Trades to look ahead, up to 10,000. */
  tradeCount: number;
  /** Loss that counts as ruin, as a fraction of starting capital, in (0, 1]: 0.3 is down 30%. */
  lossLimit: number;
  /** Optional gain at which trading stops, as a fraction of starting capital: 0.1 is up 10%. */
  profitTarget?: number;
}

/** What {@link riskOfRuin} reports. The probabilities add to 1. */
export interface RiskOfRuin {
  /** Probability of losing `lossLimit` within `tradeCount` trades, and before any `profitTarget`. */
  ruinProbability: number;
  /** Probability of reaching `profitTarget` first. Present only when it is supplied. */
  targetProbability?: number;
  /** Probability of reaching neither limit within `tradeCount` trades. */
  unresolvedProbability: number;
  /** Average number of trades placed before stopping at a limit or at `tradeCount`. */
  expectedTradeCount: number;
  /** Losing trades in a row, from the start, that reach `lossLimit`. `null` when no streak can. */
  consecutiveLossesToRuin: number | null;
}

const INPUT_KEYS = [
  'winProbability',
  'winAmount',
  'riskPerTrade',
  'sizing',
  'tradeCount',
  'lossLimit',
  'profitTarget',
] as const;

function outOfRange(
  functionName: string,
  field: string,
  domain: string,
  value: number,
): InputError {
  return new InputError(`${functionName}: ${field} must be ${domain}; got ${value}.`, {
    code: ErrorCode.InputOutOfRange,
    context: { field, value },
  });
}

/**
 * Risk of ruin: the exact probability that a run of independent win-or-lose trades loses a set share
 * of starting capital, from your win rate, payoff and bet size.
 *
 * Add `profitTarget` to ask which comes first, such as making 10% before losing 10%. The result is
 * calculated, not simulated. It assumes every trade has the same odds and payoff and that trades do
 * not depend on each other, so real losing streaks can be worse.
 *
 * @example
 * ```ts
 * import { riskOfRuin } from '@insiderfinance/totalfinance/risk';
 *
 * // Win 45% of trades, make 1.5× the risk, risk 2% of the account each time.
 * const odds = riskOfRuin({
 *   winProbability: 0.45,
 *   winAmount: 1.5,
 *   riskPerTrade: 0.02,
 *   sizing: 'fixed-fraction',
 *   tradeCount: 200,
 *   lossLimit: 0.2,
 * });
 * odds.value.ruinProbability; // 0.16: a 16% chance of being down 20% at some point
 * odds.value.consecutiveLossesToRuin; // 12
 * ```
 */
export function riskOfRuin(
  input: RiskOfRuinInput,
): Computed<
  RiskOfRuin,
  { sizing: RiskOfRuinInput['sizing']; trades: 'independent-identical'; method: 'exact-recursion' }
> {
  const functionName = 'riskOfRuin';
  requireArgumentObject(functionName, 'input', input);
  ensureKnownKeys(functionName, 'input', input, INPUT_KEYS);
  requireFiniteFields(
    functionName,
    input,
    ['winProbability', 'winAmount', 'riskPerTrade', 'tradeCount', 'lossLimit'],
    {
      exampleCall:
        "riskOfRuin({ winProbability: 0.45, winAmount: 1.5, riskPerTrade: 0.02, sizing: 'fixed-fraction', tradeCount: 200, lossLimit: 0.2 })",
    },
  );
  const { winProbability, winAmount, riskPerTrade, sizing, tradeCount, lossLimit, profitTarget } =
    input;
  ensureEnum(sizing, ['fixed-fraction', 'fixed-amount'], 'sizing', functionName);
  if (!(winProbability > 0 && winProbability < 1)) {
    throw outOfRange(functionName, 'winProbability', 'in (0, 1)', winProbability);
  }
  ensurePositive(winAmount, 'winAmount', functionName);
  if (!(riskPerTrade > 0 && riskPerTrade <= 1)) {
    throw outOfRange(functionName, 'riskPerTrade', 'in (0, 1]', riskPerTrade);
  }
  if (!(lossLimit > 0 && lossLimit <= 1)) {
    throw outOfRange(functionName, 'lossLimit', 'in (0, 1]', lossLimit);
  }
  if (!Number.isSafeInteger(tradeCount) || tradeCount < 1 || tradeCount > MAX_TRADE_COUNT) {
    throw outOfRange(
      functionName,
      'tradeCount',
      `a whole number from 1 to ${MAX_TRADE_COUNT.toLocaleString('en-US')} (work grows with its square)`,
      tradeCount,
    );
  }
  ensureFiniteWhenPresent(profitTarget, 'profitTarget', functionName);
  if (profitTarget !== undefined) ensurePositive(profitTarget, 'profitTarget', functionName);

  // Capital measured so that every win adds `gain` and every loss adds `loss`: in logs when bets
  // compound, in fractions of starting capital when they do not.
  const compounding = sizing === 'fixed-fraction';
  const gain = compounding ? Math.log1p(riskPerTrade * winAmount) : riskPerTrade * winAmount;
  const loss = compounding ? Math.log1p(-riskPerTrade) : -riskPerTrade;
  const ruinLevel = (compounding ? Math.log1p(-lossLimit) : -lossLimit) * (1 - LIMIT_TOLERANCE);
  const targetLevel =
    profitTarget === undefined
      ? Number.NaN // Nothing reaches it, not even capital too large for a double.
      : (compounding ? Math.log1p(profitTarget) : profitTarget) * (1 - LIMIT_TOLERANCE);
  // A 100% bet makes `loss` −Infinity, and 0 losses of it must still be 0.
  const capitalLevel = (wins: number, losses: number): number =>
    wins * gain + (losses === 0 ? 0 : losses * loss);

  // active[w] is the probability of still trading with w wins. Capital rises with w, so the win
  // counts still in play are one unbroken range and only its two ends can touch a limit.
  const lossProbability = 1 - winProbability;
  const active = new Float64Array(tradeCount + 1);
  active[0] = 1;
  let fewestWins = 0;
  let mostWins = 0;
  let ruinProbability = 0;
  let targetProbability = 0;
  let expectedTradeCount = 0;
  for (let trade = 1; trade <= tradeCount && fewestWins <= mostWins; trade++) {
    expectedTradeCount += Math.max(0, 1 - ruinProbability - targetProbability);
    active[mostWins + 1] = active[mostWins]! * winProbability;
    for (let wins = mostWins; wins > fewestWins; wins--) {
      active[wins] = active[wins]! * lossProbability + active[wins - 1]! * winProbability;
    }
    active[fewestWins] = active[fewestWins]! * lossProbability;
    mostWins++;
    while (fewestWins <= mostWins && capitalLevel(fewestWins, trade - fewestWins) <= ruinLevel) {
      ruinProbability += active[fewestWins++]!;
    }
    while (fewestWins <= mostWins && capitalLevel(mostWins, trade - mostWins) >= targetLevel) {
      targetProbability += active[mostWins--]!;
    }
  }
  let unresolvedProbability = 0;
  for (let wins = fewestWins; wins <= mostWins; wins++) unresolvedProbability += active[wins]!;

  const streak = loss === -Infinity ? 1 : Math.max(1, Math.ceil(ruinLevel / loss));
  const warnings: QuantWarning[] = [];
  if (!Number.isFinite(streak)) {
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${functionName}: a fixed fraction of what is left never loses everything, so lossLimit ${lossLimit} is out of reach and ruinProbability is 0. Set lossLimit to the loss at which you would stop, such as 0.5.`,
        'warn',
        { lossLimit, riskPerTrade },
      ),
    );
  }

  return requireRepresentableResult(functionName, {
    value: {
      // Sums of thousands of roundings can land a hair above 1.
      ruinProbability: Math.min(1, ruinProbability),
      ...(profitTarget === undefined ? {} : { targetProbability: Math.min(1, targetProbability) }),
      unresolvedProbability: Math.min(1, unresolvedProbability),
      expectedTradeCount,
      consecutiveLossesToRuin: Number.isFinite(streak) ? streak : null,
    },
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      sizing,
      trades: 'independent-identical' as const,
      method: 'exact-recursion' as const,
    },
    diagnostics: { warnings },
  });
}
