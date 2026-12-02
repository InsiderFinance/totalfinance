import {
  assertFiniteValue,
  CONVENTIONS_VERSION,
  ensureKnownKeys,
  requireArgumentArray,
  requireArgumentObject,
  type QuantWarning,
} from '@totalfinance/core';
import { instant, requireChartBars, type ChartInstant } from './chart-data.js';
import { swings, type SwingPoint } from './price-action.js';
import type { TimeBar } from './resample.js';
import { requireInRange, requireOneOf, requirePeriod } from './validate.js';

const names = [
  'doubleTop',
  'doubleBottom',
  'headAndShoulders',
  'inverseHeadAndShoulders',
  'cupAndHandle',
  'inverseCupAndHandle',
  'ascendingTriangle',
  'descendingTriangle',
  'bullishSymmetricalTriangle',
  'bearishSymmetricalTriangle',
] as const;
export type ChartPatternName = (typeof names)[number];
export interface PatternPivot extends ChartInstant {
  kind: 'high' | 'low';
  price: number;
}
export interface PatternRail {
  from: SwingPoint;
  to: SwingPoint;
}
export interface ChartPattern {
  name: ChartPatternName;
  direction: 'bullish' | 'bearish';
  pivots: PatternPivot[];
  confirmedAt: ChartInstant;
  state: 'awaitingBreakout' | 'brokenOut' | 'invalidated' | 'expired';
  /** First decisive close, or the first bar outside the detection horizon. */
  resolvedAt: ChartInstant | null;
  breakout: (ChartInstant & { close: number; level: number; target: number }) | null;
  breakoutRail: PatternRail;
  invalidationRail: PatternRail;
  height: number;
  /** One measured move from the rail at the breakout, or at confirmation while pending. */
  projectedTarget: number;
}
export interface ChartPatternsInput {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Pattern names to detect. Default all ten. */
  patterns?: readonly ChartPatternName[];
  /** Bars on each side of a swing that must be strictly beyond it. Default 2. */
  strength?: number;
  /** Maximum relative mismatch of matching extremes or a horizontal rail, default 0.01. */
  toleranceFraction?: number;
}
export interface ChartPatternReport {
  patterns: ChartPattern[];
  assumptions: {
    conventionsVersion: string;
    strength: number;
    toleranceFraction: number;
    patterns: readonly ChartPatternName[];
    breakoutBasis: 'close';
  };
  diagnostics: { warnings: QuantWarning[] };
}

function rail(a: SwingPoint, b = a): PatternRail {
  return { from: { index: a.index, price: a.price }, to: { index: b.index, price: b.price } };
}
function at(line: PatternRail, index: number): number {
  const { from, to } = line;
  return from.index === to.index
    ? from.price
    : from.price + (to.price - from.price) * ((index - from.index) / (to.index - from.index));
}
function band(a: SwingPoint, b: SwingPoint, fraction: number): number {
  return Math.max(Math.abs(a.price), Math.abs(b.price)) * fraction;
}
function matches(a: SwingPoint, b: SwingPoint, fraction: number): boolean {
  return Math.abs(a.price - b.price) <= band(a, b, fraction);
}

interface Geometry {
  name: ChartPatternName;
  sign: 1 | -1;
  pivots: PatternPivot[];
  trigger: PatternRail;
  stop: PatternRail;
  height: number;
  converging?: boolean;
}
function reversals(points: PatternPivot[], bars: readonly TimeBar[], fraction: number): Geometry[] {
  const found: Geometry[] = [];
  const [a, b, c] = points.slice(-3);
  if (a && b && c && matches(a, c, fraction)) {
    const sign = a.kind === 'high' ? -1 : 1;
    const height = sign * (b.price - (a.price / 2 + c.price / 2));
    if (height > band(a, c, fraction))
      found.push({
        name: sign === 1 ? 'doubleBottom' : 'doubleTop',
        sign,
        pivots: [a, b, c],
        trigger: rail(b),
        stop: rail(sign * a.price < sign * c.price ? a : c),
        height,
      });
  }

  const [left, neck1, head, neck2, right] = points.slice(-5);
  if (left && neck1 && head && neck2 && right && matches(left, right, fraction)) {
    const sign = left.kind === 'high' ? -1 : 1;
    const trigger = rail(neck1, neck2);
    const height = sign * (at(trigger, head.index) - head.price);
    const shouldersClearNeck =
      sign * (neck1.price - left.price) > 0 && sign * (neck2.price - right.price) > 0;
    if (
      shouldersClearNeck &&
      height > 0 &&
      sign * (left.price - head.price) > band(left, head, fraction) &&
      sign * (right.price - head.price) > band(right, head, fraction)
    )
      found.push({
        name: sign === 1 ? 'inverseHeadAndShoulders' : 'headAndShoulders',
        sign,
        pivots: [left, neck1, head, neck2, right],
        trigger,
        stop: rail(head),
        height,
      });
  }

  const [rim, bottom, second, handle] = points.slice(-4);
  if (rim && bottom && second && handle && matches(rim, second, fraction)) {
    const sign = rim.kind === 'high' ? 1 : -1;
    const lip = sign * rim.price > sign * second.price ? rim : second;
    const height = sign * (lip.price - bottom.price);
    const pullback = sign * (second.price - handle.price);
    const width = second.index - rim.index;
    if (
      height > band(rim, second, fraction) &&
      pullback > 0 &&
      pullback <= height / 2 &&
      handle.index - second.index < width &&
      bottom.index - rim.index >= 2 &&
      second.index - bottom.index >= 2
    ) {
      // A single V-shaped spike cannot supply the time near the basin required by the cup.
      let basinBars = 0;
      for (let i = rim.index + 1; i < second.index; i++) {
        const extreme = sign === 1 ? bars[i]!.low : bars[i]!.high;
        if (sign * (extreme - bottom.price) <= height / 3) basinBars++;
      }
      if (basinBars >= Math.max(2, Math.ceil(width / 3)))
        found.push({
          name: sign === 1 ? 'cupAndHandle' : 'inverseCupAndHandle',
          sign,
          pivots: [rim, bottom, second, handle],
          trigger: rail(lip),
          stop: rail(handle),
          height,
        });
    }
  }
  return found;
}

function triangles(points: PatternPivot[], fraction: number): Geometry[] {
  const pivots = points.slice(-4);
  if (pivots.length !== 4) return [];
  const [h1, h2] = pivots.filter((p) => p.kind === 'high');
  const [l1, l2] = pivots.filter((p) => p.kind === 'low');
  if (!h1 || !h2 || !l1 || !l2) return [];
  const upper = rail(h1, h2),
    lower = rail(l1, l2);
  const first = pivots[0]!.index,
    last = pivots[3]!.index;
  const height = at(upper, first) - at(lower, first);
  const remaining = at(upper, last) - at(lower, last);
  if (remaining <= 0 || remaining >= height) return [];
  const flatTop = matches(h1, h2, fraction),
    flatBottom = matches(l1, l2, fraction);
  const rising = !flatBottom && l2.price > l1.price,
    falling = !flatTop && h2.price < h1.price;
  const found: Geometry[] = [];
  if (rising && (flatTop || falling))
    found.push({
      name: flatTop ? 'ascendingTriangle' : 'bullishSymmetricalTriangle',
      sign: 1,
      pivots,
      trigger: upper,
      stop: lower,
      height,
      converging: true,
    });
  if (falling && (flatBottom || rising))
    found.push({
      name: flatBottom ? 'descendingTriangle' : 'bearishSymmetricalTriangle',
      sign: -1,
      pivots,
      trigger: lower,
      stop: upper,
      height,
      converging: true,
    });
  return found;
}

function evaluate(shape: Geometry, bars: readonly TimeBar[], strength: number): ChartPattern {
  const { pivots, sign } = shape;
  const last = pivots[pivots.length - 1]!.index;
  const confirmation = last + strength;
  const deadline = confirmation + last - pivots[0]!.index;
  const pattern: ChartPattern = {
    name: shape.name,
    direction: sign === 1 ? 'bullish' : 'bearish',
    pivots,
    confirmedAt: instant(bars, confirmation),
    state: 'awaitingBreakout',
    resolvedAt: null,
    breakout: null,
    breakoutRail: shape.trigger,
    invalidationRail: shape.stop,
    height: shape.height,
    projectedTarget: at(shape.trigger, confirmation) + sign * shape.height,
  };
  for (let i = confirmation; i < bars.length; i++) {
    const level = at(shape.trigger, i),
      stop = at(shape.stop, i),
      close = bars[i]!.close;
    if (i > deadline || (shape.converging && sign * (level - stop) <= 0)) pattern.state = 'expired';
    else if (sign * (close - stop) < 0) pattern.state = 'invalidated';
    else if (sign * (close - level) > 0) {
      pattern.state = 'brokenOut';
      pattern.projectedTarget = level + sign * shape.height;
      pattern.breakout = { ...instant(bars, i), close, level, target: pattern.projectedTarget };
    } else continue;
    pattern.resolvedAt = instant(bars, i);
    break;
  }
  return pattern;
}

/** Find named formations from confirmed alternating swings. Pass patterns to query one or several names. */
export function chartPatterns(input: ChartPatternsInput): ChartPatternReport {
  const name = 'chartPatterns';
  requireArgumentObject(name, 'input', input);
  ensureKnownKeys(name, 'input', input, ['bars', 'patterns', 'strength', 'toleranceFraction']);
  const { bars, patterns = names, strength = 2, toleranceFraction = 0.01 } = input;
  const timeWarnings = requireChartBars(bars, name);
  requirePeriod(strength, name, 'strength');
  requireInRange(toleranceFraction, name, 'toleranceFraction', 0, 1);
  requireArgumentArray(name, 'patterns', patterns);
  const selected = new Set<ChartPatternName>();
  for (const pattern of patterns) selected.add(requireOneOf(pattern, names, name, 'patterns'));
  const swing = swings(bars, { strength });
  const sequence = (points: SwingPoint[], kind: PatternPivot['kind']) =>
    points.map((p) => ({ ...p, timestampMs: bars[p.index]!.timestampMs, kind }));
  const ordered = [...sequence(swing.highs, 'high'), ...sequence(swing.lows, 'low')].sort(
    (a, b) => a.index - b.index,
  );
  const recent: PatternPivot[] = [];
  const detections: ChartPattern[] = [];
  for (let i = 0; i < ordered.length; i++) {
    const p = ordered[i]!;
    // Outside bars lack an intrabar ordering. Start a fresh sequence after one.
    if (ordered[i + 1]?.index === p.index) {
      recent.length = 0;
      i++;
      continue;
    }
    const previous = recent.at(-1);
    if (previous?.kind === p.kind) {
      if (p.kind === 'high' ? p.price <= previous.price : p.price >= previous.price) continue;
      recent.pop();
    }
    recent.push(p);
    if (recent.length > 5) recent.shift();
    for (const shape of [
      ...reversals(recent, bars, toleranceFraction),
      ...triangles(recent, toleranceFraction),
    ]) {
      if (selected.has(shape.name)) detections.push(evaluate(shape, bars, strength));
    }
  }
  const result: ChartPatternReport = {
    patterns: detections,
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      strength,
      toleranceFraction,
      patterns: [...selected],
      breakoutBasis: 'close',
    },
    diagnostics: { warnings: [...timeWarnings, ...swing.diagnostics.warnings] },
  };
  assertFiniteValue(name, result);
  return result;
}
