# Year-to-date statement periods

Status: proposed 2026-12-29, awaiting maintainer review. No implementation has started. Dogfood finding DX-20.

## Outcome and non-goals

A 10-Q reports cash flows for the fiscal year so far: three, six or nine months. Today the library has
no label for the six- and nine-month figures and refuses them, so a second- or third-quarter cash-flow
statement cannot be used at all. After this change a caller can hold those figures under their real
name and turn them into the quarter or the trailing twelve months they contain.

Not included: fetching filings, guessing a missing prior period, annualizing a partial year, and
restating earlier periods. No estimate is ever produced from an incomplete set.

## Decisions

1. **One new period type.** `FundamentalPeriod.periodType` gains `'year-to-date'`. It requires
   `fiscalQuarter`, the last quarter included, and only 2 or 3 is accepted. Three months from the start
   of the year is a `'quarter'` and twelve is a `'year'`, so every span has exactly one name. A
   refusal says which one to use.
2. **`quarterFromYearToDate({ cumulative, previousCumulative })`** returns the standalone quarter.

   | `cumulative`     | `previousCumulative` | Result |
   | ---------------- | -------------------- | ------ |
   | year to date, Q2 | quarter, Q1          | Q2     |
   | year to date, Q3 | year to date, Q2     | Q3     |
   | year             | year to date, Q3     | Q4     |

   Any other pair is refused. Income and cash-flow amounts are subtracted. Balances come from
   `cumulative`, because a balance is a point in time.

3. **`trailingTwelveMonthsFromYearToDate({ lastYear, yearToDate, priorYearToDate })`** returns last year
   plus this year so far, less the same span a year ago. `yearToDate` and `priorYearToDate` are both
   Q1 quarters, both Q2 year-to-date or both Q3 year-to-date, one fiscal year apart, and `lastYear` is
   the full year that `priorYearToDate` belongs to. Balances come from `yearToDate`.
4. **Compatible or refused.** Currency and monetary scale must match, fiscal years must fit the table
   and period ends must ascend. Where both sides of a subtraction state `periodStartDate`, they must
   start the same day.
5. **Nothing is invented.** An optional amount missing from any input is absent from the result.
   `dilutedSharesOutstanding` is an average, which cannot be subtracted, so it is always absent. Per-share
   calls already refuse or report a missing share count, and a caller who knows it can add it.
6. **Point in time.** The result becomes available when its latest input did. It carries no accession
   or form, because it is not a filing.
7. **Existing calls.** `trailingTwelveMonthStatements` still takes four quarters; its refusal of a
   year-to-date period names `quarterFromYearToDate`. Ratios treat year-to-date as they treat a
   quarter: computed over the stated span, never annualized, with the period type in the report.
8. **`analyzeFundamentals` compares like with like.** It takes the last two visible statement sets as
   current and prior without looking at their period type. A nine-month and a three-month set can end
   on the same day, so it will refuse a series that mixes period types and name the types it found.
   This also closes the same gap for a series that mixes quarters and years today.
9. **Transports.** The company-valuation operation accepts the new period type through its existing
   schema over HTTP and MCP. The two functions stay in the SDK; no new operation is added.

## Slices

- [ ] S1: the period type, its validation, the mixed-series refusal, and their schemas.
- [ ] S2: the two functions with tests from hand-worked statements, including every refused pair,
      missing optional amounts and a scale mismatch.
- [ ] S3: a worked 10-Q example in the dogfood guide, changeset and regenerated artifacts.

## Exit gate

Four quarters built from Q1, two year-to-date sets and the year add back to the year exactly in
whole reported units. Every amount in the trailing twelve months from decision 3 equals
`trailingTwelveMonthStatements` over the same four quarters. PR checks are green. Merge and release
remain separate decisions.
