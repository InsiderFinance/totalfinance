/**
 * Gamma levels read from exposures the caller already has: walls from per-strike GEX, zero gamma
 * from a spot profile. No pricing engine, so supplied and modeled exposures share one definition;
 * `ExposureProfile.levels()` uses the same selectors.
 */
import {
  ErrorCode,
  InputError,
  ensureKnownKeys,
  ensurePositive,
  requireArgumentArray,
  requireArgumentObject,
  requireFiniteFields,
} from '@totalfinance/core';

/**
 * One strike's gamma exposure by option type, each already summed across expiries. Sign each option
 * type one way, as a convention does: every call the same sign, every put the same sign. Walls
 * compare sizes, so rows that mix dealer sides within a type (some calls signed one way, some the
 * other) give the strike with the largest |call GEX| − |put GEX|, not the largest net GEX.
 */
export interface StrikeGammaExposure {
  strike: number;
  /** Call GEX at the strike, in any unit and under any one-sign-per-type convention. */
  callGex: number;
  /** Put GEX at the strike, in the same unit and under the same convention. */
  putGex: number;
}

/** Input for {@link gammaWalls}. */
export interface GammaWallsInput {
  /** Current spot price: call walls are strictly above it, put walls strictly below. */
  spot: number;
  /**
   * One row per strike, strikes ascending — what `exposure().byStrike(['gex'])` and
   * `exposureFromGreeks().byStrike` return. Extra fields are ignored.
   */
  byStrike: readonly StrikeGammaExposure[];
}

/** The strikes {@link gammaWalls} selects. */
export interface GammaWalls {
  /** Strike strictly ABOVE spot where |call GEX| most exceeds |put GEX|; null when none does. */
  callWall: number | null;
  /** Strike strictly BELOW spot where |put GEX| most exceeds |call GEX|; null when none does. */
  putWall: number | null;
}

/** Net gamma exposure re-evaluated at one hypothetical spot price. */
export interface GammaProfilePoint {
  spot: number;
  /** Net signed GEX of the whole book if the underlying traded at `spot`. */
  gex: number;
}

/** Input for {@link zeroGammaLevels}. */
export interface ZeroGammaInput {
  /** Current spot price, used to choose the nearest crossing. */
  spot: number;
  /**
   * Net GEX by hypothetical spot, spots ascending — for example the `cells` of
   * `exposure().scenarioMap({ spot: grid, metrics: ['gex'] })`. Extra fields are ignored. Each
   * crossing is placed on a straight line between its two points, so a finer grid near a crossing
   * places it closer to where the curve crosses.
   */
  profile: readonly GammaProfilePoint[];
}

/** The crossings {@link zeroGammaLevels} finds. */
export interface ZeroGammaLevels {
  /**
   * The crossing nearest the current spot, on either side, where net GEX turns from NEGATIVE BELOW
   * to POSITIVE ABOVE; null when there is none.
   */
  zeroGamma: number | null;
  /** Every crossing in the profile, in both directions, ascending. */
  gammaFlips: number[];
}

/** Shared boundary: a closed request of a positive spot and rows with ascending positive keys. */
function requireLevelsInput(
  functionName: string,
  input: object,
  rowsField: string,
  rowFields: readonly string[],
): void {
  const exampleCall = () =>
    `${functionName}({ spot: 100, ${rowsField}: [{ ${rowFields.join(': 1, ')}: 1 }] })`;
  requireArgumentObject(functionName, 'input', input);
  ensureKnownKeys(functionName, 'input', input, ['spot', rowsField]);
  requireFiniteFields(functionName, input, ['spot'], { exampleCall });
  const { spot, [rowsField]: rows } = input as { spot: number } & Record<string, unknown>;
  ensurePositive(spot, 'spot', functionName);
  requireArgumentArray(functionName, rowsField, rows);
  const key = rowFields[0]!;
  let previous = 0;
  for (const [i, row] of (rows as Record<string, number>[]).entries()) {
    const path = `${rowsField}[${i}]`;
    requireFiniteFields(functionName, row, rowFields, { exampleCall, path });
    const value = row[key]!;
    if (value <= previous) {
      throw new InputError(
        `${functionName}: ${path}.${key} must be > ${previous}; list each ${key} once, ascending. Received ${value}.`,
        { code: ErrorCode.InputOutOfRange, context: { field: `${path}.${key}`, value } },
      );
    }
    previous = value;
  }
}

/** {@link gammaWalls} for rows already known to be valid. */
export function selectGammaWalls({ spot, byStrike }: GammaWallsInput): GammaWalls {
  let callWall: number | null = null;
  let putWall: number | null = null;
  let mostCalls = 0;
  let mostPuts = 0;
  for (const { strike, callGex, putGex } of byStrike) {
    const imbalance = Math.abs(callGex) - Math.abs(putGex);
    // Strict comparisons over ascending strikes, so the lower strike keeps a tie.
    if (strike > spot && imbalance > mostCalls) {
      mostCalls = imbalance;
      callWall = strike;
    } else if (strike < spot && imbalance < mostPuts) {
      mostPuts = imbalance;
      putWall = strike;
    }
  }
  return { callWall, putWall };
}

/** {@link zeroGammaLevels} for a profile already known to be valid. */
export function selectZeroGamma({ spot, profile }: ZeroGammaInput): ZeroGammaLevels {
  const gammaFlips: number[] = [];
  let zeroGamma: number | null = null;
  // The last nonzero point, and the first point of a run of exact zeros after it. Only a change of
  // sign is a crossing: a profile that fades to exactly zero (far from every strike) has none.
  let before: GammaProfilePoint | undefined;
  let zeroAt: number | undefined;
  for (const here of profile) {
    if (here.gex === 0) {
      zeroAt ??= here.spot;
      continue;
    }
    if (before !== undefined && before.gex < 0 !== here.gex < 0) {
      const flip: number =
        zeroAt ??
        before.spot + ((here.spot - before.spot) * (0 - before.gex)) / (here.gex - before.gex);
      gammaFlips.push(flip);
      // Zero gamma is a turn UP through zero. Flips ascend, so the lower price keeps a tie.
      if (
        here.gex > 0 &&
        (zeroGamma === null || Math.abs(flip - spot) < Math.abs(zeroGamma - spot))
      ) {
        zeroGamma = flip;
      }
    }
    before = here;
    zeroAt = undefined;
  }
  return { zeroGamma, gammaFlips };
}

/**
 * Call and put walls from per-strike gamma exposure — the selection `exposure().levels()` makes, for
 * a caller who already has the exposures (for example from `exposureFromGreeks`).
 *
 * A strike's imbalance is `|callGex| − |putGex|`. The call wall is the strike strictly above spot
 * with the largest positive imbalance; the put wall is the strike strictly below spot with the most
 * negative one. A strike at spot is neither, the lower strike wins a tie, and a side with no
 * qualifying strike is null. With calls signed + and puts −, imbalance is net GEX; unlike net GEX
 * it still separates call-heavy from put-heavy strikes when both sides carry the same sign.
 *
 * @example
 * const { callWall, putWall } = gammaWalls({ spot: 100, byStrike: [
 *   { strike: 95, callGex: 1_000, putGex: -6_000 },
 *   { strike: 105, callGex: 8_000, putGex: -2_000 },
 * ] }); // callWall 105, putWall 95
 */
export function gammaWalls(input: GammaWallsInput): GammaWalls {
  requireLevelsInput('gammaWalls', input, 'byStrike', ['strike', 'callGex', 'putGex']);
  return selectGammaWalls(input);
}

/**
 * Zero-gamma crossings of a spot profile — the selection `exposure().levels()` makes, for a caller
 * who already has net GEX at a grid of spot prices. Each change of sign is interpolated linearly
 * between its two points and listed in `gammaFlips`. `zeroGamma` is the one nearest the current spot,
 * the lower on a tie, where net GEX turns from negative below to positive above. Only the supplied
 * prices are searched: nothing is extrapolated beyond them.
 *
 * That direction is what "zero gamma" is read as: short gamma below it, long gamma above. It assumes
 * positive GEX means long gamma, so a sign convention that reverses GEX reverses which flips qualify.
 *
 * The selection is the same as `levels()`, but the placement can differ. `levels()` can re-price the
 * book, so it halves the 0.5% step a crossing is in six times before drawing its line; this function
 * draws the line between the two points you give. On a 0.5%-of-spot grid they can differ by up to
 * about 0.1% of spot, most near the close on an expiry day, when same-day gamma bends the curve. For
 * `levels()`'s number, give finer points around the crossing.
 *
 * @example
 * const { zeroGamma } = zeroGammaLevels({ spot: 100, profile: [
 *   { spot: 95, gex: -2_000 },
 *   { spot: 100, gex: 2_000 },
 * ] }); // zeroGamma 97.5
 */
export function zeroGammaLevels(input: ZeroGammaInput): ZeroGammaLevels {
  requireLevelsInput('zeroGammaLevels', input, 'profile', ['spot', 'gex']);
  return selectZeroGamma(input);
}
