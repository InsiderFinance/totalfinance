---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**Behavior change: `callWall`, `putWall` and `zeroGamma` from `exposure().levels()` change meaning.**
The structure-exposures operation and MCP tool return the same new levels.

- `callWall` is now the strike strictly above spot where |call GEX| most exceeds |put GEX|, and
  `putWall` the strike strictly below spot where |put GEX| most exceeds |call GEX|, each summed across
  expiries. Before, each was the strike with the largest call or put GEX anywhere, so both walls were
  often one strike, and a wall could sit on the wrong side of spot. Either is now `null` when no strike
  on its side qualifies. The lower strike wins a tie.
- `zeroGamma` (also in `netDrift()`) is the nearest net-GEX sign change within 50% of spot; it was
  within 20%. Levels that were `null` can now be a price. `gammaFlips` covers the same wider range.
- Net GEX that only fades to, or touches, exactly zero is no longer counted as a flip. A flip needs
  opposite signs on its two sides.

Add `gammaWalls({ spot, byStrike })` and `zeroGammaLevels({ spot, profile })`, the same selections for
exposures you already have, such as an `exposureFromGreeks` report.
