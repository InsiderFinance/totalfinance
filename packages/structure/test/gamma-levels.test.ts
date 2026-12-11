import { ErrorCode, InputError, resolvedExpiry } from '@totalfinance/core';
import type { OptionQuote, OptionType } from '@totalfinance/core';
import { describe, expect, it } from 'vitest';
import {
  exposure,
  exposureFromGreeks,
  gammaExposure,
  gammaWalls,
  zeroGammaLevels,
  type ExposureConvention,
  type GammaWallsInput,
  type ZeroGammaInput,
} from '@totalfinance/structure';

const row = (strike: number, callGex: number, putGex: number) => ({ strike, callGex, putGex });

describe('gammaWalls', () => {
  it('finds the most call-heavy strike above spot and the most put-heavy strike below', () => {
    const byStrike = [row(90, 100, -900), row(95, 100, -400), row(105, 300, -50), row(110, 800, 0)];
    expect(gammaWalls({ spot: 100, byStrike })).toStrictEqual({ callWall: 110, putWall: 90 });
  });

  it('ignores the wrong side of spot, however large the exposure there', () => {
    const byStrike = [
      row(90, 9_000, 0), // call-heavy below spot: not a call wall
      row(95, 0, -10),
      row(105, 10, 0),
      row(110, 0, -9_000), // put-heavy above spot: not a put wall
    ];
    expect(gammaWalls({ spot: 100, byStrike })).toStrictEqual({ callWall: 105, putWall: 95 });
  });

  it('excludes a strike exactly at spot from both sides', () => {
    expect(gammaWalls({ spot: 100, byStrike: [row(100, 9_000, -1)] })).toStrictEqual({
      callWall: null,
      putWall: null,
    });
    expect(gammaWalls({ spot: 100, byStrike: [row(100, 1, -9_000)] })).toStrictEqual({
      callWall: null,
      putWall: null,
    });
    const around = [row(99.99, 0, -1), row(100, 9_000, -1), row(100.01, 1, 0)];
    expect(gammaWalls({ spot: 100, byStrike: around })).toStrictEqual({
      callWall: 100.01,
      putWall: 99.99,
    });
  });

  it('is null on a side with no qualifying strike', () => {
    const none = { callWall: null, putWall: null };
    expect(gammaWalls({ spot: 100, byStrike: [] })).toStrictEqual(none);
    expect(gammaWalls({ spot: 100, byStrike: [row(90, 5, -1), row(110, 1, -5)] })).toStrictEqual(
      none,
    );
    // Equal call and put exposure is not an imbalance, and neither is none at all.
    expect(gammaWalls({ spot: 100, byStrike: [row(90, 5, -5), row(110, 0, 0)] })).toStrictEqual(
      none,
    );
  });

  it('gives a tie to the lower strike on both sides', () => {
    const byStrike = [row(85, 0, -7), row(90, 1, -8), row(105, 7, 0), row(110, 9, -2)];
    expect(gammaWalls({ spot: 100, byStrike })).toStrictEqual({ callWall: 105, putWall: 85 });
  });

  it('nets calls against puts at one strike, so a busy balanced strike is not a wall', () => {
    const byStrike = [row(95, 9_000, -9_010), row(98, 0, -20), row(105, 9_010, -9_000)];
    expect(gammaWalls({ spot: 100, byStrike })).toStrictEqual({ callWall: 105, putWall: 98 });
  });

  it('selects the same strikes whichever way a convention signs calls and puts', () => {
    const size = [row(90, 100, 900), row(95, 100, 400), row(105, 300, 50), row(110, 800, 700)];
    for (const [calls, puts] of [
      [1, -1],
      [-1, -1],
      [1, 1],
      [-1, 1],
    ] as const) {
      const byStrike = size.map((r) => row(r.strike, calls * r.callGex, puts * r.putGex));
      expect(gammaWalls({ spot: 100, byStrike })).toStrictEqual({ callWall: 105, putWall: 90 });
    }
  });

  it('refuses malformed input with typed errors', () => {
    const good = [row(90, 1, -2), row(110, 2, -1)];
    const refusals: [unknown, string, RegExp][] = [
      [undefined, ErrorCode.InputWrongType, /gammaWalls: input must be an object/],
      [{ byStrike: good }, ErrorCode.InputMissingField, /spot/],
      [{ spot: 0, byStrike: good }, ErrorCode.InputOutOfRange, /spot must be > 0/],
      [{ spot: Number.NaN, byStrike: good }, ErrorCode.InputNaN, /spot/],
      [{ spot: 100 }, ErrorCode.InputWrongType, /byStrike must be an array/],
      [{ spot: 100, strikes: good }, ErrorCode.InputUnknownField, /"strikes"/],
      [{ spot: 100, byStrike: [null] }, ErrorCode.InputWrongType, /byStrike\[0\]/],
      [
        { spot: 100, byStrike: [{ strike: 90, callGex: 1 }] },
        ErrorCode.InputMissingField,
        /byStrike\[0\]\.putGex/,
      ],
      [
        { spot: 100, byStrike: [row(90, 1, Number.POSITIVE_INFINITY)] },
        ErrorCode.InputNotFinite,
        /byStrike\[0\]\.putGex/,
      ],
      [
        { spot: 100, byStrike: [row(-5, 1, 1)] },
        ErrorCode.InputOutOfRange,
        /byStrike\[0\]\.strike/,
      ],
      // Two rows for one strike must be summed by the caller, and strikes must ascend.
      [{ spot: 100, byStrike: [good[0], good[0]] }, ErrorCode.InputOutOfRange, /once, ascending/],
      [{ spot: 100, byStrike: [...good].reverse() }, ErrorCode.InputOutOfRange, /ascending/],
    ];
    for (const [input, code, message] of refusals) {
      const call = () => gammaWalls(input as GammaWallsInput);
      expect(call, JSON.stringify(input)).toThrow(InputError);
      expect(call, JSON.stringify(input)).toThrow(message);
      expect(call, JSON.stringify(input)).toThrow(expect.objectContaining({ code }));
    }
  });
});

describe('zeroGammaLevels', () => {
  const profile = (...points: [spot: number, gex: number][]) =>
    points.map(([spot, gex]) => ({ spot, gex }));

  it('picks the nearest turn from negative below to positive above, on either side', () => {
    const points = profile([60, -4], [80, 4], [100, 6], [120, -2], [140, 2]);
    // 115 turns the other way: listed in gammaFlips, never zeroGamma, however near it is.
    const gammaFlips = [70, 115, 130];
    for (const [spot, zeroGamma] of [
      [80, 70],
      [99, 70],
      [101, 130],
      [115, 130],
      [140, 130],
    ] as const) {
      expect(zeroGammaLevels({ spot, profile: points })).toStrictEqual({ zeroGamma, gammaFlips });
    }
  });

  it('is null when the only sign change is from positive below to negative above', () => {
    expect(zeroGammaLevels({ spot: 100, profile: profile([90, 2], [110, -2]) })).toStrictEqual({
      zeroGamma: null,
      gammaFlips: [100],
    });
  });

  it('gives a tie to the lower price', () => {
    const points = profile([80, -1], [90, 1], [110, -1], [120, 1]);
    expect(zeroGammaLevels({ spot: 100, profile: points })).toStrictEqual({
      zeroGamma: 85,
      gammaFlips: [85, 100, 115],
    });
  });

  it('is null when net GEX never changes sign', () => {
    const none = { zeroGamma: null, gammaFlips: [] };
    expect(zeroGammaLevels({ spot: 100, profile: [] })).toStrictEqual(none);
    expect(zeroGammaLevels({ spot: 100, profile: profile([100, 5]) })).toStrictEqual(none);
    expect(zeroGammaLevels({ spot: 100, profile: profile([90, 5], [110, 1]) })).toStrictEqual(none);
    expect(zeroGammaLevels({ spot: 100, profile: profile([90, 0], [110, 0]) })).toStrictEqual(none);
  });

  it('does not count a profile that fades to exactly zero at an edge', () => {
    const none = { zeroGamma: null, gammaFlips: [] };
    expect(
      zeroGammaLevels({ spot: 100, profile: profile([50, 0], [75, 0], [100, 4], [125, 2]) }),
    ).toStrictEqual(none);
    expect(
      zeroGammaLevels({ spot: 100, profile: profile([75, -2], [100, -4], [125, 0], [150, 0]) }),
    ).toStrictEqual(none);
  });

  it('does not count touching zero and returning to the same sign', () => {
    expect(
      zeroGammaLevels({ spot: 100, profile: profile([80, 3], [90, 0], [100, 0], [110, 3]) }),
    ).toStrictEqual({ zeroGamma: null, gammaFlips: [] });
    // … and a real change after it is placed where it happens, not at the earlier zero.
    expect(
      zeroGammaLevels({ spot: 100, profile: profile([80, -3], [90, 0], [100, -3], [110, 3]) }),
    ).toStrictEqual({ zeroGamma: 105, gammaFlips: [105] });
  });

  it('counts a change across a run of exact zeros once, at the first zero', () => {
    expect(
      zeroGammaLevels({ spot: 100, profile: profile([80, -3], [90, 0], [100, 0], [110, 3]) }),
    ).toStrictEqual({ zeroGamma: 90, gammaFlips: [90] });
    expect(
      zeroGammaLevels({ spot: 100, profile: profile([80, 3], [90, 0], [100, 0], [110, -3]) }),
    ).toStrictEqual({ zeroGamma: null, gammaFlips: [90] });
  });

  it('refuses malformed input with typed errors', () => {
    const refusals: [unknown, string, RegExp][] = [
      [null, ErrorCode.InputWrongType, /zeroGammaLevels: input must be an object/],
      [{ profile: [] }, ErrorCode.InputMissingField, /spot/],
      [{ spot: -1, profile: [] }, ErrorCode.InputOutOfRange, /spot must be > 0/],
      [{ spot: 100 }, ErrorCode.InputWrongType, /profile must be an array/],
      [
        { spot: 100, profile: [], range: 0.2 },
        ErrorCode.InputUnknownField,
        /unknown field "range"/,
      ],
      [{ spot: 100, profile: [{ spot: 90 }] }, ErrorCode.InputMissingField, /profile\[0\]\.gex/],
      [
        { spot: 100, profile: profile([110, 1], [90, -1]) },
        ErrorCode.InputOutOfRange,
        /profile\[1\]\.spot must be > 110/,
      ],
    ];
    for (const [input, code, message] of refusals) {
      const call = () => zeroGammaLevels(input as ZeroGammaInput);
      expect(call, JSON.stringify(input)).toThrow(InputError);
      expect(call, JSON.stringify(input)).toThrow(message);
      expect(call, JSON.stringify(input)).toThrow(expect.objectContaining({ code }));
    }
  });
});

describe('the selectors and exposure().levels() are one definition', () => {
  const asOf = Date.parse('2026-06-15T14:30:00-04:00');
  const expiries = ['2026-06-19', '2026-07-17', '2026-12-18'];
  const spot = 100;
  let seed = 7;
  const random = () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 2 ** 32;
  };
  const chain = (): OptionQuote[] =>
    expiries.flatMap((expiry) =>
      [70, 80, 85, 90, 95, 100, 105, 110, 115, 120, 130].flatMap((strike) =>
        (['call', 'put'] as OptionType[]).map((type) => ({
          contract: {
            underlying: 'X',
            type,
            style: 'european' as const,
            strike,
            expiry,
            ...resolvedExpiry(expiry),
            multiplier: 100,
          },
          timestampMs: asOf,
          impliedVolatility: 0.15 + 0.3 * random(),
          openInterest: Math.floor(random() ** 3 * 5_000),
        })),
      ),
    );
  const market = { spot, riskFreeRate: 0.04, asOf };
  const conventions: ExposureConvention[] = [
    'callsPositivePutsNegative',
    'dealerShortGamma',
    { calls: -1, puts: 1 },
    { calls: 1, puts: 1 },
  ];

  it('over many random books and every sign convention', () => {
    for (let book = 0; book < 12; book++) {
      const quotes = chain();
      const walls = conventions.map((convention) => {
        const full = exposure({ quotes, market, config: { convention } });
        const { callWall, putWall, zeroGamma, gammaFlips } = full.levels();
        expect(gammaWalls({ spot, byStrike: full.byStrike(['gex']) })).toStrictEqual({
          callWall,
          putWall,
        });
        if (callWall !== null) expect(callWall).toBeGreaterThan(spot);
        if (putWall !== null) expect(putWall).toBeLessThan(spot);
        // A selective profile reports the same levels.
        expect(gammaExposure({ quotes, market, config: { convention } }).levels()).toStrictEqual(
          full.levels(),
        );
        // The sweep: 0.5× to 1.5× spot, every 0.5% of spot.
        const grid = Array.from({ length: 201 }, (_, i) => spot / 2 + (spot * i) / 200);
        const { cells } = full.scenarioMap({ spot: grid, metrics: ['gex'] });
        const sweep = zeroGammaLevels({ spot, profile: cells });
        expect(sweep.gammaFlips).toHaveLength(gammaFlips.length);
        // `levels()` then reads each flip off the profile in 1/64 of that step.
        const step = spot / 200;
        const exact = sweep.gammaFlips.map((flip) => {
          const low = Math.floor(flip / step) * step;
          const fine = Array.from({ length: 65 }, (_, i) => low + (step * i) / 64);
          const inStep = full.scenarioMap({ spot: fine, metrics: ['gex'] });
          return zeroGammaLevels({ spot, profile: inStep.cells }).gammaFlips[0]!;
        });
        for (const [i, flip] of exact.entries()) expect(flip).toBeCloseTo(gammaFlips[i]!, 9);
        if (zeroGamma === null) expect(sweep.zeroGamma).toBeNull();
        else expect(zeroGamma).toBe(gammaFlips[sweep.gammaFlips.indexOf(sweep.zeroGamma!)]);
        return { callWall, putWall };
      });
      for (const each of walls) expect(each).toStrictEqual(walls[0]);
      // Under calls +, puts − the walls are the extreme net GEX on each side of spot.
      const naive = exposure({ quotes, market, config: { convention: conventions[0]! } });
      const net = naive.byStrike(['gex']);
      const above = net.filter((r) => r.strike > spot && r.gex > 0);
      const below = net.filter((r) => r.strike < spot && r.gex < 0);
      above.sort((a, b) => b.gex - a.gex);
      below.sort((a, b) => a.gex - b.gex);
      expect(walls[0]).toStrictEqual({
        callWall: above[0]?.strike ?? null,
        putWall: below[0]?.strike ?? null,
      });
    }
  });

  it('gives supplied Greeks the walls the modeled profile reports for the same Greeks', () => {
    const quotes = chain();
    const modeled = exposure({
      quotes,
      market,
      config: { convention: 'callsPositivePutsNegative' },
    });
    const supplied = exposureFromGreeks({
      quotes: modeled.contracts.map((c) => ({
        contract: {
          underlying: 'X',
          type: c.type,
          style: 'european' as const,
          strike: c.strike,
          expiry: c.expiry,
          ...resolvedExpiry(c.expiry),
          multiplier: c.multiplier,
        },
        timestampMs: asOf,
        source: 'feed',
        openInterest: c.openInterest,
        greeks: { gamma: c.gamma, provenance: { source: 'feed', timestampMs: asOf } },
      })),
      market: { underlying: 'X', spot, source: 'feed', timestampMs: asOf, asOf },
      config: {
        gexConvention: { calls: 1, puts: -1 },
        gammaUnit: 'per1PercentMove',
        maximumObservationAgeMs: 0,
      },
      metrics: ['gex'],
    });
    const { callWall, putWall } = modeled.levels();
    expect(callWall).not.toBeNull();
    expect(putWall).not.toBeNull();
    expect(gammaWalls({ spot, byStrike: supplied.byStrike })).toStrictEqual({ callWall, putWall });
  });
});
