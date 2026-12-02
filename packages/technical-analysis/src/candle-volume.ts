import { ensureKnownKeys, ErrorCode, InputError, requireArgumentObject } from '@totalfinance/core';
import {
  chartStudyReport,
  instant,
  validateChartInput,
  type ChartInstant,
  type ChartStudyReport,
} from './chart-data.js';
import {
  placeSessionBars,
  requireBarInterval,
  utcPeriodStart,
  type CalendarAnchor,
  type SessionCalendar,
  type SessionPlacements,
} from './session-history.js';
import type { TimeBar } from './resample.js';
import {
  requireBooleanWhenPresent,
  requireInRange,
  requireNonNegative,
  requireOneOf,
  requirePeriod,
} from './validate.js';

/** Relative tolerance for classified buy + sell volume against the bar total. */
const CLASSIFIED_TOLERANCE = 1e-9;

type VolumeBar = TimeBar & { volume: number };
/**
 * Where the buy/sell split comes from. Volumes are in the feed's own units (shares, contracts or
 * base-asset quantity).
 * - `taker`: each bar's reported aggressor-buy quantity (`takerBuyVolume`, 0 to `volume`).
 * - `classified`: each bar's `buyVolume` and `sellVolume`, which must sum to `volume` within a
 *   relative tolerance of 1e-9.
 * - `closeLocation`: an estimate, buy fraction (close − low) / (high − low), even on a flat bar.
 */
type VolumeSource =
  | { method: 'taker'; bars: readonly (VolumeBar & { takerBuyVolume: number })[] }
  | { method: 'closeLocation'; bars: readonly VolumeBar[] }
  | {
      method: 'classified';
      bars: readonly (VolumeBar & { buyVolume: number; sellVolume: number })[];
    };
interface SideVolumes {
  /** Total volume in the feed's units. */
  totalVolume: number;
  /** Aggressor-buy (or estimated buy) volume. */
  buyVolume: number;
  /** Aggressor-sell (or estimated sell) volume. */
  sellVolume: number;
}
interface SplitVolumes extends SideVolumes {
  /** Buy share of total volume, 0 to 100. Zero total volume gives 50. */
  buyPercent: number;
  /** Sell share of total volume, 0 to 100; `100 − buyPercent`. */
  sellPercent: number;
}
/** Rolling window over bars. `sum` reports window totals, `mean` per-bar averages; shares are volume-weighted either way. */
type VolumeWindow = { aggregation: 'sum' | 'mean'; period: number };
export type CandleVolumeSplitInput = VolumeSource & { window?: VolumeWindow };
export type AnchoredVolumeDeltaInput = VolumeSource & {
  /**
   * Where the cumulative delta restarts: `'none'` never, a UTC boundary (`'hour'`, `'day'`,
   * `'week'` from Monday, `'month'`, `'year'`), or an exchange session calendar in the same form as
   * `sessionRangeHistory`. With a session calendar, only bars in the selected hours add to the sum;
   * other bars report their own delta and a null `cumulativeDelta`.
   */
  anchor: CalendarAnchor | 'none' | SessionCalendar;
  /**
   * Declare that the first anchor period is complete from its start. Otherwise its cumulative
   * delta is null until the next boundary, unless its first bar shows coverage from the start
   * (the same rule as `sessionRangeHistory`'s `firstPeriodFromOpen`).
   */
  firstAnchorFromStart?: boolean;
  /**
   * Declared bar length in milliseconds, for a `usEquities` anchor. At least 20 hours (such as
   * 86_400_000) reads each bar as a whole session on its New York date; shorter or omitted places
   * each bar by its start time. Default: omitted.
   */
  barIntervalMs?: number;
  /**
   * Declare that the feed starts and ends every bar at the session's boundaries, as for
   * `sessionRangeHistory`. Without it, a bar whose length crosses a boundary adds a warning.
   */
  sessionAlignedBars?: boolean;
};
type VolumeMethod = VolumeSource['method'];

function sides(input: VolumeSource, name: string): SideVolumes[] {
  requireOneOf(input.method, ['taker', 'classified', 'closeLocation'], name, 'method');
  return input.bars.map((bar, index) => {
    const path = `bars[${index}]`;
    const totalVolume = requireNonNegative(bar.volume, name, `${path}.volume`);
    let buyVolume: number;
    let sellVolume: number | undefined;
    if (input.method === 'taker') {
      const taker = input.bars[index]!.takerBuyVolume;
      if (taker === undefined || taker === null)
        throw new InputError(
          `${name}: ${path}.takerBuyVolume is missing. The taker method needs the reported aggressor-buy quantity on every bar; use method: 'classified' with buyVolume and sellVolume, or method: 'closeLocation' to estimate the split from the candle.`,
          { code: ErrorCode.InputMissingField, context: { index, field: 'takerBuyVolume' } },
        );
      buyVolume = requireInRange(taker, name, `${path}.takerBuyVolume`, 0, totalVolume);
    } else if (input.method === 'classified') {
      const row = input.bars[index]!;
      buyVolume = requireInRange(row.buyVolume, name, `${path}.buyVolume`, 0, totalVolume);
      sellVolume = requireInRange(row.sellVolume, name, `${path}.sellVolume`, 0, totalVolume);
      const residual = buyVolume + sellVolume - totalVolume;
      const tolerance = CLASSIFIED_TOLERANCE * totalVolume;
      if (Math.abs(residual) > tolerance)
        throw new InputError(
          `${name}: ${path} buyVolume + sellVolume must equal volume within a relative tolerance of 1e-9. Residual ${residual} exceeds ${tolerance}.`,
          {
            code: ErrorCode.InputOutOfRange,
            context: { index, residual, tolerance, volume: totalVolume },
          },
        );
    } else
      buyVolume =
        totalVolume * (bar.high === bar.low ? 0.5 : (bar.close - bar.low) / (bar.high - bar.low));
    return { totalVolume, buyVolume, sellVolume: sellVolume ?? totalVolume - buyVolume };
  });
}
function proportions(row: SideVolumes): SplitVolumes {
  const buyPercent = row.totalVolume === 0 ? 50 : 100 * (row.buyVolume / row.totalVolume);
  return { ...row, buyPercent, sellPercent: 100 - buyPercent };
}
/**
 * Per-bar or rolling volume-weighted split, with an explicit source for aggressor side. Without a
 * window every row is a split. With one, rows are null until `period` bars exist.
 */
export function candleVolumeSplit(
  input: CandleVolumeSplitInput,
): ChartStudyReport<
  (SplitVolumes | null)[],
  { method: VolumeMethod; window: VolumeWindow | null }
> {
  const name = 'candleVolumeSplit';
  const timeWarnings = validateChartInput(name, input, ['method', 'window']);
  const { window } = input;
  if (window !== undefined) {
    requireArgumentObject(name, 'window', window);
    ensureKnownKeys(name, 'window', window, ['aggregation', 'period']);
    requireOneOf(window.aggregation, ['sum', 'mean'], name, 'window.aggregation');
    requirePeriod(window.period, name, 'window.period');
  }
  const rows = sides(input, name);
  if (!window)
    return chartStudyReport(
      name,
      rows.map(proportions),
      { method: input.method, window: null },
      timeWarnings,
    );
  const { period, aggregation } = window;
  const divisor = aggregation === 'mean' ? period : 1;
  let prefixBuy = 0;
  let prefixSell = 0;
  const points = rows.map((row, i) => {
    // A window is the previous block's suffix plus the current block's prefix. Adding only
    // nonnegative quantities preserves the smaller trades when a dominant bar leaves the window.
    if (i % period === 0) {
      prefixBuy = 0;
      prefixSell = 0;
      for (let k = i - 2; k >= Math.max(0, i - period); k--) {
        rows[k]!.buyVolume += rows[k + 1]!.buyVolume;
        rows[k]!.sellVolume += rows[k + 1]!.sellVolume;
      }
    }
    prefixBuy += row.buyVolume;
    prefixSell += row.sellVolume;
    if (i + 1 < period) return null;
    const suffix = (i + 1) % period === 0 ? undefined : rows[i + 1 - period];
    const buy = prefixBuy + (suffix?.buyVolume ?? 0);
    const sell = prefixSell + (suffix?.sellVolume ?? 0);
    return proportions({
      totalVolume: (buy + sell) / divisor,
      buyVolume: buy / divisor,
      sellVolume: sell / divisor,
    });
  });
  return chartStudyReport(
    name,
    points,
    { method: input.method, window: { ...window } },
    timeWarnings,
  );
}
export interface CandleDeltaPoint extends SideVolumes {
  at: ChartInstant;
  /** `buyVolume − sellVolume` for this bar, in volume units. */
  delta: number;
  /** `delta` as a percentage of this bar's volume, −100 to 100; zero volume gives 0. */
  deltaPercent: number;
  /**
   * Running sum of `delta` since the anchor's start, in volume units. Null during a partial first
   * anchor period, and for bars outside the selected hours of a session calendar.
   */
  cumulativeDelta: number | null;
  /** Start of this bar's anchor period in Unix milliseconds; null with `anchor: 'none'`. */
  anchorStartMs: number | null;
}
/** Cumulative signed volume across UTC periods or exchange sessions. The initial partial anchor is explicit. */
export function anchoredVolumeDelta(input: AnchoredVolumeDeltaInput): ChartStudyReport<
  CandleDeltaPoint[],
  {
    method: VolumeMethod;
    anchor: CalendarAnchor | 'none' | 'usEquities' | 'exchange';
    hours: 'regular' | 'extended' | 'continuous';
    firstAnchorFromStart: boolean;
    /** The declared bar interval, or null when none was declared. */
    barIntervalMs: number | null;
    /** True when a declared interval of at least 20 hours read US equities bars as whole sessions. */
    barsAsSessions: boolean;
    /** True when the caller declared that bars end at the session's boundaries. */
    sessionAlignedBars: boolean;
  }
> {
  const name = 'anchoredVolumeDelta';
  const timeWarnings = validateChartInput(name, input, [
    'method',
    'anchor',
    'firstAnchorFromStart',
    'barIntervalMs',
    'sessionAlignedBars',
  ]);
  const sessionAlignedBars = requireBooleanWhenPresent(
    input.sessionAlignedBars,
    name,
    'sessionAlignedBars',
  );
  const { anchor, firstAnchorFromStart = false } = input;
  requireBooleanWhenPresent(firstAnchorFromStart, name, 'firstAnchorFromStart');
  const barIntervalMs = requireBarInterval(name, input.barIntervalMs);
  const bars = input.bars as readonly TimeBar[];
  let placements: readonly {
    periodStartMs: number | null;
    eligible: boolean;
    coversOpen: boolean;
  }[];
  let anchorName: CalendarAnchor | 'none' | 'usEquities' | 'exchange';
  let hours: 'regular' | 'extended' | 'continuous' = 'continuous';
  let placed: Omit<SessionPlacements, 'placements'> = {
    barIntervalMs: barIntervalMs ?? null,
    barsAsSessions: false,
    warnings: [],
  };
  if (typeof anchor === 'object' && anchor !== null) {
    requireOneOf(
      (anchor as { type: string }).type,
      ['usEquities', 'exchange'],
      name,
      'anchor.type',
    );
    ({ placements, ...placed } = placeSessionBars({
      name,
      bars,
      calendar: anchor,
      ...(barIntervalMs === undefined ? {} : { barIntervalMs }),
      ...(sessionAlignedBars === undefined ? {} : { sessionAlignedBars }),
    }));
    anchorName = anchor.type;
    hours = anchor.hours;
  } else {
    const utc = requireOneOf(
      anchor as string,
      ['none', 'hour', 'day', 'week', 'month', 'year'] as const,
      name,
      'anchor',
    );
    anchorName = utc;
    placements = bars.map((bar) => {
      const periodStartMs = utc === 'none' ? null : utcPeriodStart(bar.timestampMs, utc, name);
      return {
        periodStartMs,
        eligible: true,
        coversOpen: periodStartMs === null || periodStartMs === bar.timestampMs,
      };
    });
  }
  let started = false,
    period: number | null = null,
    known = false,
    sum = 0;
  const points = sides(input, name).map((row, i) => {
    const at = instant(bars, i);
    const { periodStartMs, eligible, coversOpen } = placements[i]!;
    if (!started || periodStartMs !== period) {
      known = started || firstAnchorFromStart || coversOpen;
      started = true;
      period = periodStartMs;
      sum = 0;
    }
    const delta = row.buyVolume - row.sellVolume;
    let cumulativeDelta: number | null = null;
    if (eligible) {
      sum += delta;
      if (known) cumulativeDelta = sum;
    }
    return {
      ...row,
      at,
      delta,
      deltaPercent: row.totalVolume === 0 ? 0 : 100 * (delta / row.totalVolume),
      cumulativeDelta,
      anchorStartMs: periodStartMs,
    };
  });
  const report = chartStudyReport(
    name,
    points,
    {
      method: input.method,
      anchor: anchorName,
      hours,
      firstAnchorFromStart,
      barIntervalMs: placed.barIntervalMs,
      barsAsSessions: placed.barsAsSessions,
      sessionAlignedBars: sessionAlignedBars ?? false,
    },
    timeWarnings,
  );
  report.diagnostics.warnings.push(...placed.warnings);
  return report;
}
