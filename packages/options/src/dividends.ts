/**
 * Discrete-dividend handling shared by every engine (BSM/pro and the American engines), so the
 * `market.dividends` field is never silently ignored on one path while honored on another.
 *
 * EX-DATE CONVENTION: a date-only `exDate` resolves to the US equity market OPEN (09:30
 * America/New_York) — the instant the share stops carrying the dividend — NOT the 16:00 ET
 * option-expiry convention. See {@link parseExDateToEpoch}. A zoned datetime `exDate` is the
 * caller's explicit instant.
 */

import { type EpochMs, ErrorCode, InputError, type OptionType } from '@totalfinance/core';
import { timeToExDateYears } from './time.js';
import type { OptionMarket } from './types.js';

/** Named state needed to apply the escrowed-dividend approximation. */
export interface EscrowedSpotInput {
  spot: number;
  market: OptionMarket;
  asOf: EpochMs;
  timeToExpiryYears: number;
  riskFreeRate: number;
  functionName: string;
}

/** Whether the market carries a discrete cash-dividend schedule. */
export function hasDiscreteDividends(market: OptionMarket): boolean {
  return !!(market.dividends && market.dividends.length > 0);
}

/**
 * Escrowed-dividend spot: the spot reduced by the present value of cash dividends with an ex-date
 * strictly before expiry. This is the documented approximation used uniformly across engines for
 * discrete dividends; continuous `dividendYield` is applied separately by each model.
 *
 * It is the whole story for a European option. An American holder exercises at the real stock price,
 * which still carries every dividend not yet paid, so the American engines also need
 * {@link scheduledDividends}.
 *
 * Each dividend amount must be finite and non-negative, and the resulting escrowed spot must stay
 * positive — otherwise this throws a typed {@link InputError}. A pricer must never return a `NaN`
 * value with `converged: true` (design law #4), so a malformed or spot-exceeding dividend schedule
 * is rejected here rather than silently producing `NaN` downstream.
 */
export function escrowedSpot(input: EscrowedSpotInput): number {
  const {
    spot,
    market,
    asOf,
    timeToExpiryYears: horizonYears,
    riskFreeRate,
    functionName: fn,
  } = input;
  if (!hasDiscreteDividends(market)) return spot;
  let pv = 0;
  for (const div of market.dividends!) {
    if (!Number.isFinite(div.amount) || div.amount < 0) {
      throw new InputError(
        `${fn}: dividend amount must be a finite, non-negative number, got ${div.amount}.`,
        { code: ErrorCode.InputOutOfRange, context: { exDate: div.exDate, amount: div.amount } },
      );
    }
    // Ex-dates resolve at the market OPEN (09:30 ET): once the ex-date session has started the
    // dividend is already out of the spot, so `t <= 0` correctly drops it instead of escrowing it
    // a second time out of an intraday spot.
    const t = timeToExDateYears(asOf, div.exDate, fn);
    if (t > 0 && t < horizonYears) pv += div.amount * Math.exp(-riskFreeRate * t);
  }
  const escrowed = spot - pv;
  if (!(escrowed > 0)) {
    throw new InputError(
      `${fn}: present value of discrete dividends (${pv}) is not less than the spot (${spot}); the escrowed spot would be non-positive.`,
      {
        code: ErrorCode.InputOutOfRange,
        context: { spot, dividendPresentValue: pv, escrowedSpot: escrowed },
      },
    );
  }
  return escrowed;
}

/** A cash dividend dated by the time from valuation to its ex-date. */
export interface ScheduledDividend {
  timeYears: number;
  amount: number;
}

/**
 * The dividends {@link escrowedSpot} takes off the spot, soonest first: ex-date after valuation and
 * before expiry. Same selection rule, so the two can never disagree about what is in the spot.
 */
export function scheduledDividends(input: {
  market: OptionMarket;
  asOf: EpochMs;
  timeToExpiryYears: number;
  functionName: string;
}): ScheduledDividend[] {
  const { market, asOf, timeToExpiryYears: horizonYears, functionName } = input;
  if (!hasDiscreteDividends(market)) return [];
  return market
    .dividends!.map(({ exDate, amount }) => ({
      timeYears: timeToExDateYears(asOf, exDate, functionName),
      amount,
    }))
    .filter(({ timeYears, amount }) => timeYears > 0 && timeYears < horizonYears && amount > 0)
    .sort((a, b) => a.timeYears - b.timeYears);
}

/** Value at `timeYears` of `dividends`, every one of them still to come, at the risk-free rate. */
export function scheduledDividendValue(
  dividends: readonly ScheduledDividend[],
  timeYears: number,
  riskFreeRate: number,
): number {
  let value = 0;
  for (const dividend of dividends) {
    value += dividend.amount * Math.exp(-riskFreeRate * (dividend.timeYears - timeYears));
  }
  return value;
}

/** One way to exercise: worth `±(spotWeight · S* − strike)` now, `+` for a call and `−` for a put. */
export interface ExerciseLine {
  spotWeight: number;
  strike: number;
}

/**
 * The exercise choices at `timeYears` of an American option on the escrowed spot `S*`: exercise now,
 * or on an ex-date up to `untilYears` (a call just before it, with the dividend; a put just after).
 *
 * Exercising now is done at the stock price `S*` plus the dividends still to come. The ex-dates are
 * there because a lattice or grid level rarely falls on one, and the best moment to exercise is
 * exactly there. Waiting for a named date is a plan the holder can follow, so it never overprices.
 */
export function exerciseLines(input: {
  type: OptionType;
  strike: number;
  riskFreeRate: number;
  dividendYield: number;
  dividends: readonly ScheduledDividend[];
  timeYears: number;
  untilYears: number;
}): ExerciseLine[] {
  const { type, strike, riskFreeRate, dividendYield, timeYears, untilYears } = input;
  const due = input.dividends.filter((dividend) => dividend.timeYears > timeYears);
  const lines = [
    { spotWeight: 1, strike: strike - scheduledDividendValue(due, timeYears, riskFreeRate) },
  ];
  due.forEach((dividend, index) => {
    if (dividend.timeYears > untilYears) return;
    const wait = dividend.timeYears - timeYears;
    const received = due.slice(type === 'call' ? index : index + 1);
    lines.push({
      spotWeight: Math.exp(-dividendYield * wait),
      strike:
        strike * Math.exp(-riskFreeRate * wait) -
        scheduledDividendValue(received, timeYears, riskFreeRate),
    });
  });
  return lines;
}

/** The best of `lines` at one escrowed spot, never below zero. */
export function bestExerciseValue(
  type: OptionType,
  lines: readonly ExerciseLine[],
  escrowed: number,
): number {
  let best = 0;
  for (const { spotWeight, strike } of lines) {
    const value = spotWeight * escrowed - strike;
    best = Math.max(best, type === 'call' ? value : -value);
  }
  return best;
}
