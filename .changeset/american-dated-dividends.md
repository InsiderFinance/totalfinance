---
'@insiderfinance/totalfinance': patch
'@insiderfinance/totalfinance-mcp': patch
---

**American options with dated dividends are priced correctly.** When `market.dividends` had an ex-date
before expiry, every American engine tested early exercise against the stock price with the dividend
already taken out. Calls came out too low, because exercising just before the ex-date was never worth
it, and deep in-the-money puts too high, by up to the dividend. The value now lies within half a cent
of an independent reference on a $40 stock (#50).

- European options, and American options with no dividend before expiry, are unchanged.
- The Bjerksund–Stensland and Barone-Adesi–Whaley engines price these contracts on a small
  finite-difference grid, reported as `diagnostics.method: 'dated-dividend-grid'`.
- `extendedGreeks` on these contracts now returns the first-order Greeks with a
  `greeks.unsupported_by_engine` warning. The higher-order values it returned before came from the wrong prices.
- Implied volatilities solved from American prices with dated dividends change accordingly.

The probability of touching a price no longer returns `NaN` when the drift is very large against the
volatility (#15).
