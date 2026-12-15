import { resolvedExpiry } from '@totalfinance/core';
import type { OptionQuote, OptionType } from '@totalfinance/core';
import { describe, expect, it } from 'vitest';
import { exposure, gammaWalls, zeroGammaLevels } from '@totalfinance/structure';
import file from './fixtures/gamma-levels-cases.json';

/**
 * SHARED CASES. `fixtures/gamma-levels-cases.json` holds synthetic option books and the levels each
 * one has, computed outside this library from plain Black–Scholes and the written rules by
 * `tools/golden/generate_gamma_levels_cases.py`. Its header states the rules, units and day count,
 * so another implementation can run the same file. Change a case or a rule in the generator and
 * run it; never edit the file by hand.
 */
describe('the shared gamma-level cases', () => {
  for (const { name, spot, expected, ...book } of file.cases) {
    const { callWall, putWall, zeroGamma, gammaFlips } = expected;

    describe(name, () => {
      const profile = exposure({
        quotes: book.options.map(
          (option): OptionQuote => ({
            contract: {
              underlying: 'SYNTHETIC',
              type: option.type as OptionType,
              style: 'european',
              strike: option.strike,
              expiry: option.expiry,
              ...resolvedExpiry(option.expiry),
              multiplier: 100,
            },
            timestampMs: Date.parse(book.asOf),
            openInterest: option.openInterest,
            impliedVolatility: option.impliedVolatility,
          }),
        ),
        market: {
          spot,
          riskFreeRate: book.riskFreeRate,
          dividendYield: book.dividendYield,
          asOf: book.asOf,
        },
        config: { convention: 'callsPositivePutsNegative' },
      });

      it('the supplied per-strike exposures give exactly the expected walls', () => {
        expect(gammaWalls({ spot, byStrike: book.byStrike })).toStrictEqual({ callWall, putWall });
      });

      it('the supplied spot profile gives exactly the expected zero gamma and flips', () => {
        expect(zeroGammaLevels({ spot, profile: book.profile })).toStrictEqual({
          zeroGamma,
          gammaFlips,
        });
      });

      it('the options give the same walls, and a zero gamma within 0.05% of spot', () => {
        const levels = profile.levels();
        expect({ callWall: levels.callWall, putWall: levels.putWall }).toStrictEqual({
          callWall,
          putWall,
        });
        if (zeroGamma === null) expect(levels.zeroGamma).toBeNull();
        else expect(Math.abs(levels.zeroGamma! - zeroGamma)).toBeLessThanOrEqual(0.0005 * spot);
      });

      it('the library’s gammas and exposures are the supplied ones', () => {
        expect(profile.contracts).toHaveLength(book.options.length);
        for (const [i, option] of book.options.entries()) {
          const { gamma } = profile.contracts[i]!;
          expect(Math.abs(gamma / option.gamma - 1)).toBeLessThan(1e-9);
        }
        // The supplied exposures are rounded to the whole dollar.
        for (const [i, row] of profile.byStrike(['gex']).entries()) {
          const supplied = book.byStrike[i]!;
          expect(row.strike).toBe(supplied.strike);
          expect(Math.abs(row.callGex - supplied.callGex)).toBeLessThanOrEqual(0.5001);
          expect(Math.abs(row.putGex - supplied.putGex)).toBeLessThanOrEqual(0.5001);
        }
      });
    });
  }

  it('cover every rule', () => {
    const { cases } = file;
    expect(new Set(cases.map((c) => c.name)).size).toBe(cases.length);
    expect(cases.length).toBeGreaterThanOrEqual(10);
    const some = (test: (c: (typeof cases)[number]) => boolean) =>
      expect(cases.some(test)).toBe(true);
    const away = (c: (typeof cases)[number], level: number) => Math.abs(level - c.spot);
    some((c) => c.expected.callWall === null && c.expected.putWall !== null);
    some((c) => c.expected.putWall === null && c.expected.callWall !== null);
    some((c) => c.expected.zeroGamma === null && c.expected.gammaFlips.length > 0);
    some((c) => c.expected.zeroGamma === null && c.expected.gammaFlips.length === 0);
    some((c) => c.expected.zeroGamma !== null && c.expected.zeroGamma > c.spot);
    some((c) => c.expected.zeroGamma !== null && away(c, c.expected.zeroGamma) > 0.2 * c.spot);
    some(
      (c) =>
        c.expected.zeroGamma !== null &&
        c.expected.gammaFlips.some((flip) => away(c, flip) < away(c, c.expected.zeroGamma!)),
    );
    some((c) => c.options.some((option) => option.strike === c.spot));
    // Expiries at least a week out, so an implementation's day count hardly matters.
    for (const c of cases) {
      for (const { expiry } of c.options) {
        expect(resolvedExpiry(expiry).expiresAt - Date.parse(c.asOf)).toBeGreaterThanOrEqual(
          7 * 86_400_000,
        );
      }
    }
  });
});
