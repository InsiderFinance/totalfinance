/** Happy-path inputs for the gamma-level selectors: callWall 105, putWall 95; zeroGamma 97.5. */
import type { GammaWallsInput, ZeroGammaInput } from '@totalfinance/structure';

export const STRUCTURE_GAMMA_LEVELS_FIXTURES = {
  'structure.gammaWalls': (): [GammaWallsInput] => [
    {
      spot: 100,
      byStrike: [
        { strike: 95, callGex: 1_000, putGex: -6_000 },
        { strike: 105, callGex: 8_000, putGex: -2_000 },
      ],
    },
  ],
  'structure.zeroGammaLevels': (): [ZeroGammaInput] => [
    {
      spot: 100,
      profile: [
        { spot: 95, gex: -2_000 },
        { spot: 100, gex: 2_000 },
      ],
    },
  ],
};
