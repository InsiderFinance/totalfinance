# Backtests that know when data arrived

Status: proposed 2026-12-29, awaiting maintainer review. No implementation has started. Dogfood finding DX-14.

## Outcome and non-goals

A backtest is only honest if each decision uses data the trader could have had. `portfolioBacktest`
treats every row as known at its own timestamp. A 10:00–10:05 bar that a source published at 10:20 can
drive a 10:05 decision, and the result looks better than real trading would. Callers can avoid this
today only by building their own index of arrival times. The cross-sectional backtest already gates
its features on `availableTimestampMs`; this brings the same rule to the portfolio engine and the
trading environment built on it.

Not included: guessing a source's delay, moving any timestamp, changing how orders fill, and the
vectorized and event-driven engines, whose inputs carry no arrival time.

## Decisions

1. **Signals travel separately from prices.** `marketData` gains optional `signals`. Bars, quotes and
   trades keep their one job: marking positions and filling orders at their own timestamps.
2. **A signal row** is `{ instrumentId, intervalStartTimestampMs?, intervalEndTimestampMs,
availableTimestampMs, revisionId?, fields }`. `fields` holds named numbers, strings, booleans or
   nulls. The interval says what the row describes and the availability says when it could be known.
   A row available before its interval ends is refused.
3. **What a decision sees.** `SessionContext` gains `signals`: per instrument, the rows with
   `availableTimestampMs` at or before the decision instant, one per interval, oldest interval first.
   A row that has not arrived is not shown, and nothing hints that it exists.
4. **Revisions.** When several rows describe one interval, a decision sees the latest that had arrived
   by then. Earlier decisions keep what they saw. Two different rows for one interval with the same
   arrival time are refused as ambiguous.
5. **Arrivals do not create decision instants.** Decisions still happen at price timestamps, so adding a
   signal cannot change when a strategy trades. A signal that arrives between two prices is first
   visible at the later one.
6. **Visible, not hidden.** Diagnostics count the rows supplied, the rows no decision could see, and the
   longest gap between an interval's end and its arrival. Without `signals`, a run whose strategy is
   the caller's own code says in `assumptions` that prices were treated as known at their timestamps.
7. **The environment shares it.** `createTradingEnvironment` shows an agent the same visible rows, and
   its trace identity includes them.
8. **SDK only.** Over HTTP and MCP the strategies are declarative (model targets, or a maintained baseline
   policy) and would not read a signal, so those operations do not accept `signals`. In the SDK, a
   model-target strategy given `signals` is refused rather than ignoring them.

## Slices

- [ ] S1: the row contract, validation and the visibility rule in the portfolio engine.
- [ ] S2: the environment, its trace identity and saved-run artifacts.
- [ ] S3: an opening-range example with late bars, changeset and regenerated artifacts.

## Exit gate

Changing or removing rows that arrive after a decision leaves that decision and everything before it
identical, for ordinary rows and for revisions. A run without `signals` returns the same numbers as
today. PR checks are green. Merge and release remain separate decisions.
