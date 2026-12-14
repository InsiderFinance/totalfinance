---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**Behavior change: `callWall`, `putWall` and `zeroGamma` from `exposure().levels()` change meaning.**
The structure-exposures operation and its MCP tool report the same three levels, and `netDrift()` the
same `zeroGamma`.

- `callWall` is now the strike strictly above spot where |call GEX| most exceeds |put GEX|, and
  `putWall` the strike strictly below spot where |put GEX| most exceeds |call GEX|, each summed across
  expiries. Before, each was the strike with the largest call or put GEX anywhere, so both walls were
  often one strike, and a wall could sit on the wrong side of spot. Either is now `null` when no strike
  on its side qualifies. The lower strike wins a tie.
- `zeroGamma` is now the price nearest spot where net GEX turns from negative below to positive above.
  It was the nearest sign change in either direction, which could have long gamma below it and short
  gamma above. This reads positive GEX as long gamma, so a convention that reverses the signs
  reverses which prices qualify. `gammaFlips` still lists every sign change in both directions.
- `zeroGamma` and `gammaFlips` now search 50% either side of spot instead of 20%, so a level that was
  `null` can now be a price. `levels({ zeroGammaRange })`, `netDrift({ zeroGammaRange })` and the
  operation's `zeroGammaRange` input set another fraction, above 0 and below 1. `0.2` brings back the
  old width, but not the old rule.
- `levels()` and `netDrift()` now place each flip to within about 0.01% of spot. They drew a straight
  line across a 0.5% step before, so a flip could move when only spot did.
- The wider search costs more. The first `levels()` or `netDrift()` call evaluates the book at 201
  prices instead of 81, plus 6 for each flip, so it takes about 2.5 times as long. A later call with
  the same `zeroGammaRange` on the same profile reuses that search, so the structure-exposures
  operation searches once for both.
- Net GEX that only fades to, or touches, exactly zero is no longer counted as a flip. A flip needs
  opposite signs on its two sides.

Add `gammaWalls({ spot, byStrike })` and `zeroGammaLevels({ spot, profile })`, the same selections for
exposures you already have, such as an `exposureFromGreeks` report. `zeroGammaLevels` searches every
price in the profile you give it, however far from spot, so the profile sets the range. It draws each
crossing's line between the two points you give, where `levels()` first narrows the step, so on a
0.5%-of-spot grid the two can differ by up to about 0.1% of spot near the close on an expiry day.
`gammaWalls` compares sizes, so give it rows with one sign per option type, as a convention does.
