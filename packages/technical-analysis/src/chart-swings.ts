import {
  ensureKnownKeys,
  ErrorCode,
  InputError,
  requireArgumentArray,
  requireArgumentObject,
} from '@totalfinance/core';
import {
  chartStudyReport,
  instant,
  validateChartInput,
  type ChartInstant,
  type ChartStudyReport,
} from './chart-data.js';
import { atr } from './bars.js';
import { rsi } from './rsi.js';
import { fibRetracement, type FibLevel } from './price-action.js';
import { zigzag } from './trend.js';
import type { TimeBar } from './resample.js';
import type { DivergenceKind } from './divergence.js';
import { requireInRange, requireNonNegative, requireOneOf, requirePeriod } from './validate.js';

interface PivotWindow {
  left: number;
  right: number;
}
interface Pivot extends ChartInstant {
  price: number;
}
function confirmedPivots(
  values: readonly number[],
  window: PivotWindow,
  side: 'high' | 'low',
  bars: readonly TimeBar[],
): Pivot[] {
  const points: Pivot[] = [];
  for (let i = window.left; i + window.right < values.length; i++) {
    const value = values[i]!;
    if (!Number.isFinite(value)) continue;
    let strict = true;
    for (let j = i - window.left; j <= i + window.right; j++)
      if (j !== i && !(side === 'low' ? values[j]! > value : values[j]! < value)) {
        strict = false;
        break;
      }
    if (strict) points.push({ ...instant(bars, i), price: value });
  }
  return points;
}
function pivotWindow(
  input: { left?: number; right?: number },
  name: string,
  defaultLeft: number,
): PivotWindow {
  const { left = defaultLeft, right = 5 } = input;
  return {
    left: requirePeriod(left, name, 'left'),
    right: requirePeriod(right, name, 'right'),
  };
}
export interface RsiPivotDivergenceInput {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Wilder RSI length in bars. Default 14. */
  period?: number;
  /** Bars left of an RSI pivot that must be strictly beyond it. Default 14. */
  left?: number;
  /** Bars right of an RSI pivot that must be strictly beyond it; this delays confirmation. Default 5. */
  right?: number;
  /** Minimum bars between compared pivots, inclusive. Default 5. */
  minimumSpacing?: number;
  /** Maximum bars between compared pivots, inclusive. Default 60. */
  maximumSpacing?: number;
  /** Price field RSI is computed from. Default `'close'`. */
  source?: 'open' | 'high' | 'low' | 'close';
  /** Event kinds to return. Default all four. */
  kinds?: readonly DivergenceKind[];
}
interface RsiSwing extends ChartInstant {
  price: number;
  rsi: number;
}
export interface RsiPivotEvent {
  kind: DivergenceKind;
  /** Earlier RSI pivot, with the candle low (bullish kinds) or high (bearish kinds) in price units. */
  previous: RsiSwing;
  /** Later RSI pivot compared with `previous`. */
  pivot: RsiSwing;
  /** First bar on which the event is knowable: the later pivot plus `right` bars. */
  confirmedAt: ChartInstant;
}
interface RsiPivotRules extends PivotWindow {
  period: number;
  minimumSpacing: number;
  maximumSpacing: number;
  source: 'open' | 'high' | 'low' | 'close';
  kinds: readonly DivergenceKind[];
}
/** Compare candle extremes at consecutive confirmed RSI pivots. Spacing is in bars, inclusive. */
export function rsiPivotDivergences(
  input: RsiPivotDivergenceInput,
): ChartStudyReport<RsiPivotEvent[], RsiPivotRules> {
  const name = 'rsiPivotDivergences';
  const timeWarnings = validateChartInput(name, input, [
    'source',
    'period',
    'left',
    'right',
    'minimumSpacing',
    'maximumSpacing',
    'kinds',
  ]);
  const { bars, period = 14, source = 'close', minimumSpacing = 5, maximumSpacing = 60 } = input;
  const all = ['bullish', 'bearish', 'hiddenBullish', 'hiddenBearish'] as const;
  const { kinds = all } = input;
  requireArgumentArray(name, 'kinds', kinds);
  for (const kind of kinds) requireOneOf(kind, all, name, 'kinds');
  requireOneOf(source, ['open', 'high', 'low', 'close'], name, 'source');
  requirePeriod(period, name);
  requirePeriod(minimumSpacing, name, 'minimumSpacing');
  requirePeriod(maximumSpacing, name, 'maximumSpacing', minimumSpacing);
  const window = pivotWindow(input, name, 14);
  const values = rsi(
    bars.map((b) => b[source]),
    { period },
  );
  const events: RsiPivotEvent[] = [];
  for (const side of ['low', 'high'] as const) {
    let previous: RsiSwing | undefined;
    for (const p of confirmedPivots(values, window, side, bars)) {
      const pivot = { ...instant(bars, p.index), price: bars[p.index]![side], rsi: p.price };
      if (
        previous &&
        pivot.index - previous.index >= minimumSpacing &&
        pivot.index - previous.index <= maximumSpacing
      ) {
        let kind: DivergenceKind | undefined;
        if (pivot.price < previous.price && pivot.rsi > previous.rsi)
          kind = side === 'low' ? 'bullish' : 'hiddenBearish';
        if (pivot.price > previous.price && pivot.rsi < previous.rsi)
          kind = side === 'low' ? 'hiddenBullish' : 'bearish';
        if (kind && kinds.includes(kind))
          events.push({
            kind,
            previous,
            pivot,
            confirmedAt: instant(bars, p.index + window.right),
          });
      }
      previous = pivot;
    }
  }
  events.sort((a, b) => a.confirmedAt.index - b.confirmedAt.index);
  return chartStudyReport(
    name,
    events,
    {
      ...window,
      period,
      minimumSpacing,
      maximumSpacing,
      source,
      kinds: [...kinds],
    },
    timeWarnings,
  );
}

export interface FibonacciSwingInput {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Trailing bars searched for the swing. Default 50, minimum 2. */
  lookback?: number;
  /** `'auto'` takes the larger move in either direction. Default `'auto'`. */
  direction?: 'auto' | 'up' | 'down';
  /** Retracement fractions from 0 to 1. Default 0.236, 0.382, 0.5, 0.618 and 0.786. */
  levels?: readonly number[];
}
interface FibonacciSwing {
  direction: 'up' | 'down';
  start: Pivot;
  end: Pivot;
  levels: FibLevel[];
}
/**
 * Largest chronological high/low move in the trailing window. Ties keep the earliest completed move.
 * The selection is an as-of snapshot: a later bar can extend the swing's end or replace the swing.
 */
export function fibonacciSwingRetracement(
  input: FibonacciSwingInput,
): ChartStudyReport<
  FibonacciSwing | null,
  { lookback: number; direction: 'auto' | 'up' | 'down'; levels: readonly number[] }
> {
  const name = 'fibonacciSwingRetracement';
  const timeWarnings = validateChartInput(name, input, ['lookback', 'direction', 'levels']);
  const {
    bars,
    lookback = 50,
    direction = 'auto',
    levels = [0.236, 0.382, 0.5, 0.618, 0.786],
  } = input;
  requirePeriod(lookback, name, 'lookback', 2);
  requireOneOf(direction, ['auto', 'up', 'down'], name, 'direction');
  requireArgumentArray(name, 'levels', levels);
  for (const level of levels) requireInRange(level, name, 'level', 0, 1);
  const from = Math.max(0, bars.length - lookback);
  let low = from,
    high = from,
    best = 0,
    selected: FibonacciSwing | null = null;
  for (let i = from + 1; i < bars.length; i++) {
    const bar = bars[i]!;
    const up = bar.high - bars[low]!.low,
      down = bars[high]!.high - bar.low;
    for (const trend of ['up', 'down'] as const) {
      const size = trend === 'up' ? up : down;
      if ((direction !== 'auto' && direction !== trend) || size <= best) continue;
      const startIndex = trend === 'up' ? low : high;
      const start = {
        ...instant(bars, startIndex),
        price: trend === 'up' ? bars[low]!.low : bars[high]!.high,
      };
      const end = { ...instant(bars, i), price: trend === 'up' ? bar.high : bar.low };
      selected = { direction: trend, start, end, levels: [] };
      best = size;
    }
    if (bar.low < bars[low]!.low) low = i;
    if (bar.high > bars[high]!.high) high = i;
  }
  if (selected)
    selected.levels = fibRetracement(selected.start.price, selected.end.price, [...levels]);
  return chartStudyReport(
    name,
    selected,
    { lookback, direction, levels: [...levels] },
    timeWarnings,
  );
}

/** Touch distance: a multiple of Wilder ATR at each bar, or a fixed distance in price units. */
type TouchTolerance =
  | { type: 'atr'; period: number; multiple: number }
  | { type: 'absolute'; priceDistance: number };
export interface TrendlineEvidenceInput {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Trailing bars searched for pivots. Default 200, maximum 512. */
  windowBars?: number;
  /** Bars left of a pivot that must be strictly beyond it. Default 5. */
  left?: number;
  /** Bars right of a pivot that must be strictly beyond it; this delays confirmation. Default 5. */
  right?: number;
  /** Touches a line needs, including both anchors. Default 3, minimum 2. */
  minimumTouches?: number;
  /** Lines returned across both sides. Default 5. */
  maximumLines?: number;
  /** Pivot prices from candle lows/highs or from closes. Default `'wick'`. */
  source?: 'wick' | 'close';
  /** Default `{ type: 'atr', period: 14, multiple: 0.5 }`. */
  tolerance?: TouchTolerance;
}
export interface TouchedTrendline {
  side: 'support' | 'resistance';
  start: Pivot;
  end: Pivot;
  touches: Pivot[];
  /** Price units per bar. */
  slopePerBar: number;
  /** Bar on which both anchors and the minimum number of touches are confirmed. */
  confirmedAt: ChartInstant;
  /** Line price at the latest supplied bar, in price units. */
  projectedPrice: number;
}
interface TrendlineRules extends PivotWindow {
  windowBars: number;
  minimumTouches: number;
  maximumLines: number;
  source: 'wick' | 'close';
  tolerance: TouchTolerance;
}
/**
 * Ranked unbroken pivot lines as of the final supplied bar, with observed touch prices and confirmation
 * time. A confirmed pivot or a close beyond the adverse tolerance after the first anchor discards a
 * line. The report is an as-of snapshot: replay it bar by bar for point-in-time backtests.
 */
export function trendlineEvidence(
  input: TrendlineEvidenceInput,
): ChartStudyReport<TouchedTrendline[], TrendlineRules> {
  const name = 'trendlineEvidence';
  const timeWarnings = validateChartInput(name, input, [
    'windowBars',
    'left',
    'right',
    'minimumTouches',
    'maximumLines',
    'source',
    'tolerance',
  ]);
  const {
    bars,
    windowBars = 200,
    minimumTouches = 3,
    maximumLines = 5,
    source = 'wick',
    tolerance = { type: 'atr', period: 14, multiple: 0.5 },
  } = input;
  requirePeriod(windowBars, name, 'windowBars', 2);
  requireInRange(windowBars, name, 'windowBars', 2, 512);
  requirePeriod(minimumTouches, name, 'minimumTouches', 2);
  requirePeriod(maximumLines, name, 'maximumLines');
  requireOneOf(source, ['wick', 'close'], name, 'source');
  requireArgumentObject(name, 'tolerance', tolerance);
  requireOneOf(tolerance.type, ['atr', 'absolute'], name, 'tolerance.type');
  let distances: number[];
  if (tolerance.type === 'atr') {
    ensureKnownKeys(name, 'tolerance', tolerance, ['type', 'period', 'multiple']);
    requirePeriod(tolerance.period, name, 'tolerance.period');
    requireNonNegative(tolerance.multiple, name, 'tolerance.multiple');
    distances = atr(bars, { period: tolerance.period }).map((v) => v * tolerance.multiple);
  } else {
    ensureKnownKeys(name, 'tolerance', tolerance, ['type', 'priceDistance']);
    requireNonNegative(tolerance.priceDistance, name, 'tolerance.priceDistance');
    distances = bars.map(() => tolerance.priceDistance);
  }
  const window = pivotWindow(input, name, 5);
  const lines: TouchedTrendline[] = [];
  const rank = (a: TouchedTrendline, b: TouchedTrendline) =>
    b.touches.length - a.touches.length ||
    b.touches.at(-1)!.index - a.touches.at(-1)!.index ||
    a.start.index - b.start.index ||
    a.end.index - b.end.index;
  const seen = new Set<string>();
  for (const side of ['support', 'resistance'] as const) {
    const kind = side === 'support' ? 'low' : 'high';
    const pivots = confirmedPivots(
      bars.map((b) => (source === 'close' ? b.close : b[kind])),
      window,
      kind,
      bars,
    ).filter((p) => p.index >= bars.length - windowBars && Number.isFinite(distances[p.index]));
    for (let i = 0; i < pivots.length; i++) {
      const start = pivots[i]!;
      for (let j = i + 1; j < pivots.length; j++) {
        const end = pivots[j]!,
          slopePerBar = (end.price - start.price) / (end.index - start.index);
        const touches = [start];
        let broken = false;
        for (let k = i + 1; k < pivots.length; k++) {
          const p = pivots[k]!,
            deviation = p.price - (start.price + slopePerBar * (p.index - start.index)),
            distance = distances[p.index]!;
          if ((side === 'support' ? -deviation : deviation) > distance) {
            broken = true;
            break;
          }
          if (k === j || Math.abs(deviation) <= distance) touches.push(p);
        }
        if (broken || touches.length < minimumTouches) continue;
        // A close beyond the adverse tolerance anywhere after the first anchor breaks the rail, even
        // before a new pivot forms there. A falling knife never confirms a pivot below support.
        for (let k = start.index + 1; k < bars.length && !broken; k++) {
          const deviation = bars[k]!.close - (start.price + slopePerBar * (k - start.index));
          broken = (side === 'support' ? -deviation : deviation) > distances[k]!;
        }
        if (broken) continue;
        const key = side + ':' + touches.map((p) => p.index).join(',');
        if (seen.has(key)) continue;
        // The rail itself needs both anchors; the minimum number of touches must also be observable.
        const confirmedAt = instant(
          bars,
          Math.max(end.index, touches[minimumTouches - 1]!.index) + window.right,
        );
        const candidate = {
          side,
          start,
          end,
          touches,
          slopePerBar,
          confirmedAt,
          projectedPrice: start.price + slopePerBar * (bars.length - 1 - start.index),
        };
        if (lines.length === maximumLines && rank(candidate, lines[lines.length - 1]!) >= 0)
          continue;
        lines.push(candidate);
        seen.add(key);
        lines.sort(rank);
        if (lines.length > maximumLines) {
          const dropped = lines.pop()!;
          seen.delete(dropped.side + ':' + dropped.touches.map((p) => p.index).join(','));
        }
      }
    }
  }
  return chartStudyReport(
    name,
    lines,
    {
      ...window,
      windowBars,
      minimumTouches,
      maximumLines,
      source,
      tolerance: { ...tolerance },
    },
    timeWarnings,
  );
}

export interface ZigZagStructurePivot extends ChartInstant {
  kind: 'high' | 'low';
  price: number;
  /**
   * Bar whose reversal first confirmed this pivot. Act on the pivot at this bar, never at the pivot's
   * own bar. `null` while the pivot is provisional.
   */
  confirmedAt: ChartInstant | null;
  /** One-based position in the alternating sequence. */
  number: number;
  /** Price compared with the previous pivot of the same kind. */
  comparison: 'first' | 'higher' | 'lower' | 'equal';
  /** True only for the final pivot, which a larger move can still extend. */
  provisional: boolean;
}

/**
 * ZigZag pivots with calendar timestamps, confirmation bars and comparisons to the previous pivot of
 * the same kind. A pivot and its comparison become knowable at `confirmedAt`.
 */
export function zigzagStructure(input: {
  bars: readonly TimeBar[];
  deviation: number;
}): ChartStudyReport<ZigZagStructurePivot[], { deviation: number }> {
  const name = 'zigzagStructure';
  const timeWarnings = validateChartInput(name, input, ['deviation']);
  const { deviation } = input;
  if (typeof deviation !== 'number' || !Number.isFinite(deviation) || deviation <= 0)
    throw new InputError(
      `${name}: deviation must be a positive percentage, e.g. zigzagStructure({ bars, deviation: 5 }). Received ${deviation === undefined ? 'nothing' : deviation === null ? 'null' : String(deviation)}.`,
      {
        code:
          deviation === undefined
            ? ErrorCode.InputMissingField
            : typeof deviation !== 'number'
              ? ErrorCode.InputWrongType
              : ErrorCode.InputOutOfRange,
        context: { function: name, field: 'deviation' },
      },
    );
  const report = zigzag(input.bars, { deviation });
  let high: number | undefined, low: number | undefined;
  const value = report.pivots.map((p, i): ZigZagStructurePivot => {
    const previous = p.kind === 'high' ? high : low;
    const comparison =
      previous === undefined
        ? 'first'
        : p.price > previous
          ? 'higher'
          : p.price < previous
            ? 'lower'
            : 'equal';
    if (p.kind === 'high') high = p.price;
    else low = p.price;
    return {
      ...instant(input.bars, p.index),
      kind: p.kind,
      price: p.price,
      confirmedAt: p.confirmedIndex === null ? null : instant(input.bars, p.confirmedIndex),
      number: i + 1,
      comparison,
      provisional: report.provisional && i === report.pivots.length - 1,
    };
  });
  return {
    ...chartStudyReport(name, value, { deviation }, timeWarnings),
    diagnostics: { warnings: [...timeWarnings, ...report.diagnostics.warnings] },
  };
}

/** Most recent confirmed high and low, including the actual close on each pivot candle. */
export function priorSwingLevels(input: {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Bars left of a swing that must be strictly beyond it. Default 5. */
  left?: number;
  /** Bars right of a swing that must be strictly beyond it; this delays confirmation. Default 5. */
  right?: number;
}) {
  const name = 'priorSwingLevels';
  const timeWarnings = validateChartInput(name, input, ['left', 'right']);
  const window = pivotWindow(input, name, 5);
  const { bars } = input;
  function last(side: 'high' | 'low') {
    const point = confirmedPivots(
      bars.map((b) => b[side]),
      window,
      side,
      bars,
    ).at(-1);
    return point
      ? {
          ...point,
          close: bars[point.index]!.close,
          confirmedAt: instant(bars, point.index + window.right),
        }
      : null;
  }
  return chartStudyReport(name, { high: last('high'), low: last('low') }, window, timeWarnings);
}
/**
 * Find the most frequently retested lower and upper candle-body bands, with 10–100 bars between
 * touches. This is an as-of snapshot: the band grid starts at the window's lowest body edge and
 * spans its whole range, so a later bar can create, move or remove a line. Recompute it on each bar
 * for point-in-time backtests.
 */
export function clusteredPriceLines(input: {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Band width as a fraction of the observed body-edge range, from 0 to 1. Default 0.02. */
  toleranceFraction?: number;
  /** Trailing bars considered. Default all supplied bars. */
  windowBars?: number;
}) {
  const name = 'clusteredPriceLines';
  const timeWarnings = validateChartInput(name, input, ['toleranceFraction', 'windowBars']);
  const { bars, toleranceFraction = 0.02, windowBars } = input;
  requireInRange(toleranceFraction, name, 'toleranceFraction', 0, 1);
  if (windowBars !== undefined) requirePeriod(windowBars, name, 'windowBars');
  const start = windowBars === undefined ? 0 : Math.max(0, bars.length - windowBars),
    close = bars.at(-1)?.close;
  function line(side: 'low' | 'high') {
    const prices = bars
      .slice(start)
      .map((bar) =>
        side === 'low' ? Math.min(bar.open, bar.close) : Math.max(bar.open, bar.close),
      );
    let min = Infinity;
    let max = -Infinity;
    for (const price of prices) {
      min = Math.min(min, price);
      max = Math.max(max, price);
    }
    const width = (max - min) * toleranceFraction;
    const band = (price: number) =>
      width > 0
        ? Math.min(Math.floor((price - min) / width), Math.ceil(1 / toleranceFraction) - 1)
        : price;
    const lengths: number[] = [];
    const previous: number[] = [];
    const bands = prices.map(band);
    let best = -1;
    for (let i = 0; i < prices.length; i++) {
      lengths[i] = 1;
      previous[i] = -1;
      // The longest qualifying chain ending here can extend any same-band touch 10–100 bars ago.
      for (let j = Math.max(0, i - 100); j <= i - 10; j++) {
        if (bands[j] === bands[i] && lengths[j]! + 1 > lengths[i]!) {
          lengths[i] = lengths[j]! + 1;
          previous[i] = j;
        }
      }
      if (best === -1 || lengths[i]! > lengths[best]!) best = i;
    }
    if (best < 0 || lengths[best]! < (side === 'low' ? 2 : 3)) return null;
    const touches = [];
    for (let i = best; i >= 0; i = previous[i]!) {
      touches.push({ ...instant(bars, start + i), price: prices[i]! });
    }
    touches.reverse();
    const baseline = touches[0]!.price;
    const price =
      baseline + touches.reduce((sum, touch) => sum + (touch.price - baseline) / touches.length, 0);
    return {
      price,
      touches,
      currentPrice: close!,
      distancePercent: close === 0 ? null : 100 * ((price - close!) / Math.abs(close!)),
    };
  }
  return chartStudyReport(
    name,
    { support: line('low'), resistance: line('high') },
    { toleranceFraction, windowBars: windowBars ?? null },
    timeWarnings,
  );
}
