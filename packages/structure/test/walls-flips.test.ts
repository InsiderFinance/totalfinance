/**
 * WS1.1 (per-strike wall aggregation) + WS1.15 (nearest-spot gamma flip, gammaFlips list), and the
 * net, side-of-spot wall rule and directional ±50% zero gamma that superseded the 0.1.x definitions.
 */

import { InputError, resolvedExpiry } from '@totalfinance/core';
import { describe, expect, it } from 'vitest';
import type { OptionQuote, OptionType } from '@totalfinance/core';
import { exposure, type ExposureConvention } from '@totalfinance/structure';

const rate = 0.03;
const wSpot = 101;
const wAsOf = Date.UTC(2026, 0, 1, 10); // 10:00 UTC on 2026-01-01
const later = ['2026-01-16', '2026-02-20', '2026-03-20', '2026-04-17', '2026-05-15'];

function qw(type: OptionType, strike: number, oi: number, exp: string, uPx = wSpot): OptionQuote {
  return {
    contract: {
      underlying: 'X',
      type,
      style: 'european',
      strike,
      expiry: exp,
      multiplier: 100,
      ...resolvedExpiry(exp),
    },
    timestampMs: wAsOf,
    impliedVolatility: 0.2,
    openInterest: oi,
    underlyingPrice: uPx,
  };
}

describe('walls are the net call-heavy strike above spot and put-heavy strike below', () => {
  const levels = (rows: OptionQuote[], convention: ExposureConvention = NAIVE, spot = 100) =>
    exposure({
      quotes: rows,
      market: { spot, riskFreeRate: rate, asOf: wAsOf },
      config: { convention },
    }).levels();
  const NAIVE: ExposureConvention = 'callsPositivePutsNegative';
  const near = later[0]!;
  const far = later[1]!;
  /** Both sides hold a bigger pile of the WRONG type: the 0.1.x walls were callWall 95, putWall 105. */
  const twoSided = [
    qw('put', 90, 5000, far),
    qw('call', 95, 20_000, far),
    qw('put', 95, 3000, far),
    qw('call', 105, 5000, far),
    qw('put', 105, 1000, far),
    qw('call', 110, 500, far),
    qw('put', 110, 20_000, far),
  ];

  it('picks each wall on its own side, ignoring a larger one-sided exposure on the other', () => {
    expect(levels(twoSided)).toMatchObject({ callWall: 105, putWall: 90 });
  });

  it('moves with spot: the same book has different walls from 92 and from 108', () => {
    expect(levels(twoSided, NAIVE, 92)).toMatchObject({ callWall: 95, putWall: 90 });
    expect(levels(twoSided, NAIVE, 107)).toMatchObject({ callWall: null, putWall: 90 });
    expect(levels(twoSided, NAIVE, 111)).toMatchObject({ callWall: null, putWall: 110 });
  });

  it('is null when no strike on that side qualifies', () => {
    expect(levels([qw('call', 95, 900, far), qw('put', 105, 900, far)])).toMatchObject({
      callWall: null,
      putWall: null,
    });
    expect(levels([qw('call', 105, 900, far)])).toMatchObject({ callWall: 105, putWall: null });
    expect(levels([qw('put', 95, 900, far)])).toMatchObject({ callWall: null, putWall: 95 });
  });

  it('never picks a strike exactly at spot', () => {
    const atSpot = [qw('call', 100, 90_000, far), qw('put', 95, 10, far), qw('call', 105, 10, far)];
    expect(levels(atSpot)).toMatchObject({ callWall: 105, putWall: 95 });
    expect(levels([qw('call', 100, 90_000, far)]).callWall).toBeNull();
    expect(levels([qw('put', 100, 90_000, far)]).putWall).toBeNull();
  });

  it('cancels offsetting calls and puts at one strike', () => {
    const rows = [
      qw('call', 105, 50_000, far),
      qw('put', 105, 50_000, far),
      qw('call', 110, 200, far),
      qw('put', 95, 50_000, far),
      qw('call', 95, 50_000, far),
      qw('put', 90, 200, far),
    ];
    expect(levels(rows)).toMatchObject({ callWall: 110, putWall: 90 });
  });

  it('nets a strike across expiries before choosing', () => {
    const rows = [
      qw('call', 105, 5000, near), // call-heavy in the near expiry …
      qw('put', 105, 20_000, far), // … but put-heavy once the next expiry is added
      qw('call', 110, 300, near),
      qw('call', 110, 300, far),
      qw('put', 95, 100, near),
    ];
    expect(levels(rows.slice(0, 1).concat(rows.slice(2)))).toMatchObject({ callWall: 105 });
    expect(levels(rows)).toMatchObject({ callWall: 110, putWall: 95 });
  });

  it('is the same under every sign convention, where net GEX is not', () => {
    for (const convention of [
      'dealerShortGamma',
      { calls: -1, puts: 1 },
      { calls: 1, puts: 1 },
    ] as ExposureConvention[]) {
      expect(levels(twoSided, convention)).toMatchObject({ callWall: 105, putWall: 90 });
    }
    // Net GEX is negative at every strike here, so it cannot tell calls from puts.
    const dealer = exposure({
      quotes: twoSided,
      market: { spot: 100, riskFreeRate: rate, asOf: wAsOf },
      config: { convention: 'dealerShortGamma' },
    });
    expect(dealer.byStrike(['gex']).every((r) => r.gex < 0)).toBe(true);
  });
});

describe('zero gamma is the nearest turn up through zero within 50% of spot', () => {
  const profile = (rows: OptionQuote[], spot = 100) =>
    exposure({
      quotes: rows,
      market: { spot, riskFreeRate: rate, asOf: wAsOf },
      config: { convention: 'callsPositivePutsNegative' },
    });

  it('finds a flip 20% to 50% away, and none beyond', () => {
    const at = (put: number) =>
      profile([qw('call', 100, 1000, later[2]!, 100), qw('put', put, 1000, later[2]!, 100)]);
    const found = at(60).levels(); // puts below, calls above: negative below, positive above
    expect(found.zeroGamma).toBeGreaterThan(70);
    expect(found.zeroGamma).toBeLessThan(80);
    expect(found.gammaFlips).toEqual([found.zeroGamma]);
    expect(at(60).netDrift().zeroGamma).toBe(found.zeroGamma);
    const beyond = at(20);
    expect(beyond.levels()).toMatchObject({ zeroGamma: null, gammaFlips: [] });
    // The regime is the sign at spot, with or without a flip in range.
    expect(beyond.levels().gammaRegime).toBe('positive');
    expect(beyond.aggregate.gex).toBeGreaterThan(0);
  });

  it('stays put when only spot moves, though same-day gamma bends the profile inside a step', () => {
    const rows = [qw('call', 101, 1000, '2026-01-01', 100), qw('put', 100, 900, '2026-01-01', 100)];
    const found = Array.from({ length: 21 }, (_, i) => 99.5 + i / 20).map((spot) => {
      const book = profile(rows, spot);
      const { zeroGamma } = book.levels();
      expect(book.netDrift().zeroGamma).toBe(zeroGamma);
      return zeroGamma!;
    });
    expect(Math.max(...found) - Math.min(...found)).toBeLessThan(0.001);
  });

  it('searches as far as zeroGammaRange says, at least every 0.5% of spot', () => {
    const book = profile([
      qw('call', 100, 1000, later[2]!, 100),
      qw('put', 60, 1000, later[2]!, 100),
    ]);
    const far = book.levels().zeroGamma!; // between 70 and 80, so 20% to 30% below spot
    const none = { zeroGamma: null, gammaFlips: [], gammaRegime: 'positive' };
    expect(book.levels({ zeroGammaRange: 0.2 })).toMatchObject(none);
    expect(book.netDrift({ zeroGammaRange: 0.2 })).toMatchObject({
      zeroGamma: null,
      distanceToZeroGamma: null,
      gammaRegime: 'positive',
    });
    for (const zeroGammaRange of [0.3, 0.333, 0.5, 0.75, 0.999]) {
      const { zeroGamma } = book.levels({ zeroGammaRange });
      expect(Math.abs(zeroGamma! - far)).toBeLessThan(0.01);
      expect(book.netDrift({ zeroGammaRange }).zeroGamma).toBe(zeroGamma);
    }
    expect(book.levels({ zeroGammaRange: 0.5 })).toStrictEqual(book.levels());
    // Widening the range never moves the other levels.
    expect(book.levels({ zeroGammaRange: 0.2, pinRiskBand: 0.02 })).toStrictEqual({
      ...book.levels({ pinRiskBand: 0.02 }),
      zeroGamma: null,
      gammaFlips: [],
    });
  });

  it('refuses a zeroGammaRange that is not a fraction of spot', () => {
    for (const book of [profile([qw('call', 100, 1000, later[2]!, 100)]), profile([])]) {
      for (const call of [
        (options: object) => book.levels(options),
        (options: object) => book.netDrift(options),
      ]) {
        for (const value of [0, -0.1, 1, 20, Number.NaN, Number.POSITIVE_INFINITY, '0.2', null]) {
          expect(() => call({ zeroGammaRange: value }), String(value)).toThrow(InputError);
          expect(() => call({ zeroGammaRange: value }), String(value)).toThrow(/zeroGammaRange/);
        }
        expect(() => call({ zeroGamaRange: 0.2 })).toThrow(/did you mean "zeroGammaRange"/);
        // A percentage gets the fraction it most likely meant; 100 or more could not be one.
        expect(() => call({ zeroGammaRange: 20 })).toThrow(/Received 20; for 20% pass 0\.2\.$/);
        expect(() => call({ zeroGammaRange: 1 })).toThrow(/Received 1; for 1% pass 0\.01\.$/);
        expect(() => call({ zeroGammaRange: 150 })).toThrow(/Received 150\.$/);
      }
      expect(() => book.netDrift({ pinRiskBand: 0.01 } as never)).toThrow(/unknown field/);
      expect(() => book.netDrift(null as never)).toThrow(InputError);
    }
  });

  it('is null for a small short-dated book whose gamma fades to exactly zero away from spot', () => {
    const book = profile([qw('call', 100, 5, '2026-01-01'), qw('call', 102, 5, '2026-01-01')]);
    expect(book.atSpot(50).gex).toBe(0);
    expect(book.atSpot(150).gex).toBe(0);
    expect(book.levels()).toMatchObject({
      zeroGamma: null,
      gammaFlips: [],
      gammaRegime: 'positive',
    });
    expect(book.netDrift()).toMatchObject({ zeroGamma: null, distanceToZeroGamma: null });
  });
});

describe('walls & gamma flips aggregate correctly (WS1.1 / WS1.15)', () => {
  it('callWall is the strike with the most call OI SUMMED across expiries, not one fat contract', () => {
    const rows: OptionQuote[] = [
      ...later.map((e) => qw('call', 105, 4000, e)), // 20,000 OI split over 5 expiries
      qw('call', 110, 12000, later[1]!), // one fat 12,000-OI single-expiry contract
    ];
    const lv = exposure({
      quotes: rows,
      market: {
        spot: wSpot,
        riskFreeRate: rate,
        asOf: wAsOf,
      },
      config: {
        convention: 'callsPositivePutsNegative',
      },
    }).levels();
    expect(lv.callWall).toBe(105); // per-strike sum (20k) wins; per-contract scan would pick 110
  });

  it('putWall sums put OI per strike across expiries the same way', () => {
    const rows: OptionQuote[] = [
      ...later.map((e) => qw('put', 100, 4000, e)), // 20,000 OI split over 5 expiries
      qw('put', 95, 8000, later[1]!),
    ];
    const lv = exposure({
      quotes: rows,
      market: {
        spot: wSpot,
        riskFreeRate: rate,
        asOf: wAsOf,
      },
      config: {
        convention: 'callsPositivePutsNegative',
      },
    }).levels();
    expect(lv.putWall).toBe(100);
  });

  it('a single-expiry chain is unaffected — the fattest contract legitimately wins (regression)', () => {
    const rows: OptionQuote[] = [
      qw('call', 102, 4000, later[0]!),
      qw('call', 105, 8000, later[0]!),
    ];
    const lv = exposure({
      quotes: rows,
      market: {
        spot: wSpot,
        riskFreeRate: rate,
        asOf: wAsOf,
      },
      config: {
        convention: 'callsPositivePutsNegative',
      },
    }).levels();
    expect(lv.callWall).toBe(105);
  });

  it('zeroDaysToExpiryWall sums call+put net GEX per strike, not the single fattest contract', () => {
    const daysToExpiry = '2026-01-01'; // same calendar day as wAsOf ⇒ 0DTE bucket
    const rows: OptionQuote[] = [
      qw('call', 100, 4000, daysToExpiry), // strike 100: single 4,000-OI contract
      qw('call', 102, 3000, daysToExpiry), // strike 102: 3,000 call ...
      qw('put', 102, 3000, daysToExpiry), //  ... + 3,000 put ⇒ 6,000 summed (same-sign convention)
    ];
    const lv = exposure({
      quotes: rows,
      market: {
        spot: wSpot,
        riskFreeRate: rate,
        asOf: wAsOf,
      },
      config: {
        convention: { calls: 1, puts: 1 }, // both add ⇒ the 102 strike's summed wall wins
      },
    }).levels();
    expect(lv.zeroDaysToExpiryWall).toBe(102);
  });

  it('zeroGamma is the NEAREST flip that turns positive, and gammaFlips lists them all', () => {
    // Positive-gamma bump centered BELOW spot (calls @94) between two put walls (@82, @108) ⇒ two
    // flips: a lower one that turns positive, and an upper one, nearer spot, that turns negative.
    const rows: OptionQuote[] = [
      qw('put', 82, 6000, later[0]!),
      qw('call', 94, 7000, later[0]!),
      qw('put', 108, 6000, later[0]!),
    ];
    const lv = exposure({
      quotes: rows,
      market: {
        spot: 100,
        riskFreeRate: rate,
        asOf: wAsOf,
      },
      config: {
        convention: 'callsPositivePutsNegative',
      },
    }).levels();
    expect(lv.gammaFlips).toHaveLength(2);
    const [turnsPositive, turnsNegative] = lv.gammaFlips as [number, number];
    expect(Math.abs(turnsNegative - 100)).toBeLessThan(Math.abs(turnsPositive - 100));
    expect(lv.zeroGamma).toBe(turnsPositive);
  });

  it('picks the nearer of two flips that turn positive, not the first from the bottom', () => {
    const rows: OptionQuote[] = [
      qw('put', 70, 6000, later[0]!),
      qw('call', 82, 7000, later[0]!),
      qw('put', 92, 9000, later[0]!),
      qw('call', 106, 9000, later[0]!),
    ];
    const lv = exposure({
      quotes: rows,
      market: { spot: 100, riskFreeRate: rate, asOf: wAsOf },
      config: { convention: 'callsPositivePutsNegative' },
    }).levels();
    expect(lv.gammaFlips).toHaveLength(3);
    expect(lv.zeroGamma).toBe(lv.gammaFlips[2]);
    // Reversing the signs reverses which flips qualify: now only the middle one turns positive.
    const reversed = exposure({
      quotes: rows,
      market: { spot: 100, riskFreeRate: rate, asOf: wAsOf },
      config: { convention: { calls: -1, puts: 1 } },
    }).levels();
    expect(reversed.gammaFlips).toEqual(lv.gammaFlips);
    expect(reversed.zeroGamma).toBe(lv.gammaFlips[1]);
  });
});
