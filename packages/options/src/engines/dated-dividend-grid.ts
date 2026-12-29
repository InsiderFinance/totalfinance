/**
 * American option on a stock with dated cash dividends, for the engines whose closed form has no
 * date at which to test exercise (Barone–Adesi–Whaley, Bjerksund–Stensland).
 *
 * The model is the package's escrowed one: the stock less the present value `A(t)` of the dividends
 * still to come before expiry, `S*(t) = S(t) − A(t)`, is lognormal. A European option depends on
 * `S*` alone, so pricing it on `S*` is complete. An American holder exercises against the REAL stock
 * price `S* + A(t)`, which still carries each dividend until its ex-date. That is what makes a call
 * worth exercising just before an ex-date and a put worth keeping until after it.
 *
 * The value is Black–Scholes–Merton plus an early-exercise correction, and only the correction is on
 * the grid. BSM carries the kink at the strike, so the correction is smooth and a small grid is
 * accurate:
 *
 *   V(S*, τ) = BSM(S*, τ) + e^{−rτ} · u(x, τ),   x = ln(S* / K) + (r − q)·τ
 *
 * In the forward coordinate `x` the drift disappears and `u_τ = ½σ²(u_xx − u_x)`, so the scheme stays
 * well behaved when the volatility is small against the rate. Crank–Nicolson runs backward from
 * expiry with a time level on every ex-date. Each level takes the better of holding and exercising
 * from the in-the-money end, where the exercise region is one interval (Brennan and Schwartz).
 */

import type { OptionType } from '@totalfinance/core';
import { normalCdf, normalPdf } from '@totalfinance/math';
import { blackScholesPriceUnchecked } from '../bsm.js';
import { type ScheduledDividend, scheduledDividendValue } from '../dividends.js';
import type { NativeSpotGreeks } from './tree.js';

export interface DatedDividendOption {
  type: OptionType;
  /** The stock price less the present value of `dividends`. */
  escrowedSpot: number;
  strike: number;
  timeToExpiryYears: number;
  riskFreeRate: number;
  dividendYield: number;
  volatility: number;
  /** Dividends with an ex-date after valuation and before expiry, soonest first. */
  dividends: readonly ScheduledDividend[];
}

export interface DatedDividendSolution {
  value: number;
  /** Of the option while it is held; one exercised now moves with the stock alone. */
  spotGreeks: NativeSpotGreeks;
}

const INTERVALS = 240;
/** Time steps over the whole life, spaced evenly in √τ so they are closer together near expiry. */
const TIME_STEPS = 96;
const MINIMUM_STEPS_BETWEEN_DATES = 4;
/** The grid reaches this many standard deviations past the strike and the valuation point. */
const REACH = 6;
/** Farther than this from the strike the exercise decision is certain and needs no grid. */
const CERTAIN = 12;
/** Holding for less than this fraction of the strike is within the interpolation error. */
const INDIFFERENT = 1e-6;

/**
 * Value, `tau` years before expiry, of an option certain to finish in the money: the best single
 * date to exercise it. `due` are the dividends whose ex-date is still ahead.
 */
function certainExerciseValue(
  option: DatedDividendOption,
  spot: number,
  tau: number,
  due: readonly ScheduledDividend[],
): number {
  const { type, strike, riskFreeRate: r, dividendYield: q } = option;
  const side = type === 'call' ? 1 : -1;
  const now = option.timeToExpiryYears - tau;
  // Exercising after `wait` years delivers the stock with every dividend dated later than that.
  const exerciseAfter = (wait: number, includesDate: boolean): number => {
    let dividendsReceived = 0;
    for (const { timeYears, amount } of due) {
      const until = timeYears - now;
      if (until > wait || (includesDate && until === wait))
        dividendsReceived += amount * Math.exp(-r * until);
    }
    return side * (spot * Math.exp(-q * wait) + dividendsReceived - strike * Math.exp(-r * wait));
  };
  let best = Math.max(0, exerciseAfter(0, false), exerciseAfter(tau, false));
  let from = 0;
  const considerUpTo = (to: number): void => {
    // Between two dates only the carry changes, so the best wait is an end or the turning point.
    const turn = q > 0 && r > 0 && q !== r ? Math.log((r * strike) / (q * spot)) / (r - q) : NaN;
    if (turn > from && turn < to) best = Math.max(best, exerciseAfter(turn, false));
    from = to;
  };
  for (const { timeYears } of due) {
    const until = timeYears - now;
    considerUpTo(until);
    best = Math.max(best, exerciseAfter(until, type === 'call'));
  }
  considerUpTo(tau);
  return best;
}

interface Grid {
  /** Correction `u` at valuation, by node. */
  correction: Float64Array;
  /** Node `i` sits at `x = scale · sinh(from + i · step)`. */
  scale: number;
  from: number;
  step: number;
}

function solveCorrection(option: DatedDividendOption, x0: number): Grid {
  const { type, strike, volatility, riskFreeRate: r, dividendYield: q, dividends } = option;
  const T = option.timeToExpiryYears;
  const isCall = type === 'call';
  const side = isCall ? 1 : -1;
  const deviation = volatility * Math.sqrt(T);
  const scale = 0.15 * deviation;
  const from = Math.asinh((Math.min(0, x0) - REACH * deviation) / scale);
  const to = Math.asinh((Math.max(0, x0) + REACH * deviation) / scale);
  const step = (to - from) / INTERVALS;
  const x = Float64Array.from(
    { length: INTERVALS + 1 },
    (_, i) => scale * Math.sinh(from + i * step),
  );

  // u_τ = ½σ²(u_xx − u_x) on uneven nodes.
  const variance = volatility * volatility;
  const lower = new Float64Array(INTERVALS + 1);
  const upper = new Float64Array(INTERVALS + 1);
  for (let i = 1; i < INTERVALS; i++) {
    const below = x[i]! - x[i - 1]!;
    const above = x[i + 1]! - x[i]!;
    lower[i] = (variance * (1 + above / 2)) / (below * (below + above));
    upper[i] = (variance * (1 - below / 2)) / (above * (below + above));
  }

  const spotAt = (i: number, tau: number): number => strike * Math.exp(x[i]! - (r - q) * tau);
  const european = (spot: number, tau: number): number =>
    tau > 0
      ? blackScholesPriceUnchecked({
          type,
          spot,
          strike,
          timeToExpiryYears: tau,
          riskFreeRate: r,
          dividendYield: q,
          volatility,
        })
      : Math.max(0, side * (spot - strike));
  // Exercise starts at the in-the-money end: the highest prices for a call, the lowest for a put.
  const end = isCall ? INTERVALS : 0;
  const farEnd = INTERVALS - end;
  const inward = isCall ? -1 : 1;

  // Going backward from expiry, the dividends whose ex-date has been passed. Tracked by index:
  // comparing times that differ only by rounding would credit a dividend a level early.
  let due: readonly ScheduledDividend[] = [];
  /** By node, the correction at which exercising is worth exactly as much as holding. */
  const exerciseCorrectionAt = (tau: number): ((i: number) => number) => {
    const dividendValue = scheduledDividendValue(due, T - tau, r);
    const growth = Math.exp(r * tau);
    return (i) => {
      const spot = spotAt(i, tau);
      return (side * (spot + dividendValue - strike) - european(spot, tau)) * growth;
    };
  };

  let u: Float64Array = new Float64Array(INTERVALS + 1);
  const sweep = new Float64Array(INTERVALS + 1);
  const advance = (level: { from: number; to: number; implicitWeight: number }): void => {
    const { to: next, implicitWeight: weight } = level;
    const dt = next - level.from;
    const explicit = (1 - weight) * dt;
    const implicit = weight * dt;
    const out = new Float64Array(INTERVALS + 1);
    const endSpot = spotAt(end, next);
    out[end] =
      (certainExerciseValue(option, endSpot, next, due) - european(endSpot, next)) *
      Math.exp(r * next);
    const exerciseCorrection = exerciseCorrectionAt(next);
    // Eliminate from the far end inward, then substitute from the exercise end outward.
    const toward = isCall ? upper : lower;
    const away = isCall ? lower : upper;
    sweep[farEnd] = 0;
    for (let i = farEnd - inward; i !== end; i -= inward) {
      const middle = -lower[i]! - upper[i]!;
      const known =
        u[i]! + explicit * (lower[i]! * u[i - 1]! + middle * u[i]! + upper[i]! * u[i + 1]!);
      const previous = i + inward;
      const pivot = 1 - implicit * (middle + away[i]! * sweep[previous]!);
      sweep[i] = (implicit * toward[i]!) / pivot;
      out[i] = (known + implicit * away[i]! * out[previous]!) / pivot;
    }
    let exercising = true;
    for (let i = end + inward; i !== farEnd; i += inward) {
      out[i] = out[i]! + sweep[i]! * out[i - inward]!;
      if (!exercising) continue;
      const floor = exerciseCorrection(i);
      if (out[i]! >= floor) exercising = false;
      else out[i] = floor;
    }
    u = out;
  };

  let tau = 0;
  const advanceTo = (target: number): void => {
    const start = Math.sqrt(tau);
    const span = Math.sqrt(target) - start;
    const steps = Math.max(
      MINIMUM_STEPS_BETWEEN_DATES,
      Math.ceil((TIME_STEPS * span) / Math.sqrt(T)),
    );
    for (let k = 1; k <= steps; k++) {
      const next = k === steps ? target : (start + (span * k) / steps) ** 2;
      // Two implicit steps damp the kink an exercise date leaves (Rannacher).
      if (next > tau) advance({ from: tau, to: next, implicitWeight: k <= 2 ? 1 : 0.5 });
      tau = next;
    }
  };
  for (let d = dividends.length - 1; d >= 0; d--) {
    advanceTo(T - dividends[d]!.timeYears);
    // Up to this ex-date the holder can still exercise at a stock price that carries its dividend.
    due = dividends.slice(d);
    const exerciseCorrection = exerciseCorrectionAt(tau);
    for (let i = end; i !== farEnd; i += inward) {
      const floor = exerciseCorrection(i);
      if (u[i]! >= floor) break;
      u[i] = floor;
    }
  }
  advanceTo(T);
  return { correction: u, scale, from, step };
}

/** Four-point interpolation at a fractional node position. */
function interpolate(values: Float64Array, position: number): number {
  const index = Math.min(INTERVALS - 2, Math.max(1, Math.floor(position)));
  const w = position - index;
  return (
    (-w * (w - 1) * (w - 2) * values[index - 1]! +
      3 * (w + 1) * (w - 1) * (w - 2) * values[index]! -
      3 * (w + 1) * w * (w - 2) * values[index + 1]! +
      (w + 1) * w * (w - 1) * values[index + 2]!) /
    6
  );
}

/** Price an American option with dated dividends, with the spot Greeks read off the same grid. */
export function datedDividendAmericanSolve(option: DatedDividendOption): DatedDividendSolution {
  const { type, strike, volatility, riskFreeRate: r, dividendYield: q, dividends } = option;
  const { escrowedSpot: spot, timeToExpiryYears: T } = option;
  const side = type === 'call' ? 1 : -1;
  const exerciseNow = side * (spot + scheduledDividendValue(dividends, 0, r) - strike);
  const deviation = volatility * Math.sqrt(T);
  const x = Math.log(spot / strike) + (r - q) * T;
  const d1 = x / deviation + deviation / 2;
  const carry = Math.exp(-q * T);

  let held = blackScholesPriceUnchecked({ ...option, spot });
  let delta = side * carry * normalCdf(side * d1);
  let gamma = (carry * normalPdf(d1)) / (spot * deviation);
  if (Math.abs(x) <= CERTAIN * deviation) {
    const { correction, scale, from, step } = solveCorrection(option, x);
    const node = Math.asinh(x / scale);
    const at = (offset: number): number => interpolate(correction, (node - from) / step + offset);
    const discount = Math.exp(-r * T);
    const [below, here, above] = [at(-1), at(0), at(1)];
    // From node spacing to x = scale · sinh(node), then from x to the spot.
    const stretch = scale * Math.cosh(node);
    const slope = (above - below) / (2 * step) / stretch;
    const bend =
      ((above - 2 * here + below) / (step * step) - slope * scale * Math.sinh(node)) /
      (stretch * stretch);
    held += discount * here;
    delta += (discount * slope) / spot;
    gamma += (discount * (bend - slope)) / (spot * spot);
  } else if (side * x > 0) {
    const certain = (at: number): number => certainExerciseValue(option, at, T, dividends);
    held = certain(spot);
    delta = (certain(spot * (1 + 1e-6)) - certain(spot * (1 - 1e-6))) / (2e-6 * spot);
    gamma = 0;
  }
  return {
    // Where the grid cannot tell holding from exercising, it is exercised.
    value: Math.max(0, held - exerciseNow > INDIFFERENT * strike ? held : exerciseNow),
    spotGreeks: {
      delta,
      gamma,
      // While it is held the option earns the risk-free rate, which fixes theta from the rest.
      thetaPerYear:
        r * held - (r - q) * spot * delta - 0.5 * volatility * volatility * spot * spot * gamma,
    },
  };
}
