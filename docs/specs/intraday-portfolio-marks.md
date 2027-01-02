# Intraday portfolio P&L

Status: proposed 2026-12-29, awaiting maintainer review. No implementation has started. Dogfood finding DX-06.

## Outcome and non-goals

`portfolioPnl` and `portfolioTimeline` can only value a portfolio at midnight UTC of a date, and refuse
two valuations on one day. A caller cannot ask "what have I made since this morning?" without
pretending the time is tomorrow. After this change a valuation can be at any instant.

Not included: fetching prices, choosing the open or close for the caller, intraday returns through the
date-based performance calls, and any change to how a date is valued today.

## Decisions

1. **A mark names a date or an instant.** `PortfolioValuationMark` takes exactly one of `valuationDate`
   (unchanged: 00:00 UTC of that date) and `valuationTimestampMs`. Neither, or both, is refused.
2. **Order is by instant.** Marks strictly ascend by the instant they resolve to, so a date and an
   instant can be mixed. Two marks at the same instant are refused.
3. **The event rule does not change.** Events strictly before the mark's instant are in it; an event at
   exactly that instant belongs to the next window. A fill between two marks therefore lands in
   exactly one window, and the P&L still adds up with no residual.
4. **Results say which kind of mark they used.** `asOf` is always the exact instant, as today.
   `valuationDate` is present only when the caller gave a date, because two marks on one day would
   otherwise share a label. This makes the result field optional in TypeScript; a caller that passes
   dates sees no change in the data.
5. **Prices must be for that instant.** The market snapshot's own `asOf` is compared with the mark as it
   is today, with the existing warning when they differ.
6. **`portfolioPerformanceInputs` stays on dates.** The flow-aware return calls it feeds work in whole
   days. It refuses an instant and points to `portfolioPnl` and `portfolioTimeline`.
7. **Transports.** `portfolio.explain_pnl` and the operation that returns the timeline accept the same choice over HTTP
   and MCP. The portfolio monitor shows the instant where it now shows the date.

## Slices

- [ ] S1: the mark contract in the shared window builder, with P&L and timeline over it.
- [ ] S2: monitor labels, the two operations and their schemas.
- [ ] S3: a "P&L since yesterday's close" example, changeset and regenerated artifacts.

## Exit gate

For a day with a deposit, two fills and a dividend, the P&L of consecutive intraday windows sums to the
P&L of the whole day. Every existing date-based result is identical. PR checks are green. Merge and
release remain separate decisions.
