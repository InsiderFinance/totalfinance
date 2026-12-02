import {
  assertFiniteValue,
  CONVENTIONS_VERSION,
  ensureKnownKeys,
  requireArgumentObject,
  type QuantWarning,
  warning,
  WarningCode,
} from '@totalfinance/core';
import { instant, requireChartBars, type ChartInstant } from './chart-data.js';
import { swings, type SwingPoint } from './price-action.js';
import type { TimeBar } from './resample.js';
import { causalSwingClusters } from './swing-clusters.js';
import { rsi } from './rsi.js';
import { cmo } from './oscillators.js';
import { requireInRange, requireOneOf, requirePeriod } from './validate.js';

type Side = 'support' | 'resistance';
export interface SupportResistanceEvidenceInput {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Bars on each side of a swing that must be strictly beyond it. Default 2. */
  strength?: number;
  /** Cluster and touch band as a fraction of the level's absolute price, from 0 to 1. Default 0.005. */
  toleranceFraction?: number;
}
export interface PriceLevelEvidence {
  price: number;
  origin: Side;
  currentRole: Side | 'atPrice';
  distancePercent: number | null;
  swingTouches: ChartInstant[];
  confirmedAt: ChartInstant;
  lastTouch: ChartInstant;
  broken: boolean;
  firstBreak: ChartInstant | null;
}
export interface SupportResistanceEvidenceReport {
  levels: PriceLevelEvidence[];
  nearestSupport: PriceLevelEvidence | null;
  nearestResistance: PriceLevelEvidence | null;
  assumptions: {
    conventionsVersion: string;
    strength: number;
    toleranceFraction: number;
    breakBasis: 'closeOutsideBand';
  };
  diagnostics: { warnings: QuantWarning[] };
}

/**
 * Support and resistance clusters built in confirmation order, so later swings never regroup earlier
 * ones. A level's price is the mean of its members and becomes knowable at `confirmedAt`, when its
 * last member is confirmed. Breaks are tested from that bar. A level reported with `confirmedAt` at or
 * before bar t has the same price, members and confirmation in a report computed from bars up to t.
 */
export function supportResistanceEvidence(
  input: SupportResistanceEvidenceInput,
): SupportResistanceEvidenceReport {
  const name = 'supportResistanceEvidence';
  requireArgumentObject(name, 'input', input);
  ensureKnownKeys(name, 'input', input, ['bars', 'strength', 'toleranceFraction']);
  const { bars, strength = 2, toleranceFraction = 0.005 } = input;
  const timeWarnings = requireChartBars(bars, name);
  requirePeriod(strength, name, 'strength');
  requireInRange(toleranceFraction, name, 'toleranceFraction', 0, 1);
  const swing = swings(bars, { strength });
  const levels: PriceLevelEvidence[] = [];
  const close = bars.at(-1)?.close;
  function add(points: SwingPoint[], origin: Side): void {
    if (close === undefined) return;
    for (const { price, members } of causalSwingClusters(points, toleranceFraction)) {
      const lastPivot = members.at(-1)!.index;
      const confirmed = lastPivot + strength;
      let lastTouch = instant(bars, lastPivot);
      let firstBreak: ChartInstant | null = null;
      const band = Math.abs(price) * toleranceFraction;
      for (let i = lastPivot + 1; i < bars.length; i++) {
        const bar = bars[i]!;
        if (bar.low <= price + band && bar.high >= price - band) lastTouch = instant(bars, i);
        if (
          i >= confirmed &&
          firstBreak === null &&
          (origin === 'support' ? bar.close < price - band : bar.close > price + band)
        )
          firstBreak = instant(bars, i);
      }
      levels.push({
        price,
        origin,
        currentRole: price === close ? 'atPrice' : price < close ? 'support' : 'resistance',
        distancePercent: close === 0 ? null : ((price - close) / Math.abs(close)) * 100,
        swingTouches: members.map((p) => instant(bars, p.index)),
        confirmedAt: instant(bars, confirmed),
        lastTouch,
        broken: firstBreak !== null,
        firstBreak,
      });
    }
  }
  add(swing.lows, 'support');
  add(swing.highs, 'resistance');
  const sorted = levels.sort((a, b) => a.price - b.price);
  if (close === 0 && sorted.length > 0)
    swing.diagnostics.warnings.push(
      warning(
        WarningCode.DegenerateInput,
        'supportResistanceEvidence: the latest close is zero, so percentage distances are undefined.',
        'info',
      ),
    );
  const result: SupportResistanceEvidenceReport = {
    levels: sorted,
    nearestSupport: sorted.filter((l) => l.currentRole === 'support').at(-1) ?? null,
    nearestResistance: sorted.find((l) => l.currentRole === 'resistance') ?? null,
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      strength,
      toleranceFraction,
      breakBasis: 'closeOutsideBand',
    },
    diagnostics: { warnings: [...timeWarnings, ...swing.diagnostics.warnings] },
  };
  assertFiniteValue(name, result);
  return result;
}

interface SharedMomentumInput {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** Wilder RSI length in bars. Default 9. */
  rsiPeriod?: number;
}
export type MomentumLevelSegmentsInput = SharedMomentumInput &
  (
    | {
        /** Start a level when RSI and rolling CMO cross fixed thresholds. */
        method: 'thresholds';
        /** Chande momentum length in bars. Default 3. */
        cmoPeriod?: number;
      }
    | {
        /** Anchor a level at a confirmed strict RSI swing. */
        method: 'rsiPivots';
        /** Bars on each side of an RSI swing that must be strictly beyond it. Default 2. */
        strength?: number;
        /** Active bars a level must survive before it becomes visible. Default 3. */
        minimumLength?: number;
      }
  );
export interface MomentumLevelSegment {
  side: Side;
  price: number;
  pivot: ChartInstant;
  /** Inclusive first bar on which the level can be used. */
  start: ChartInstant;
  /** Exclusive replacement bar, or null for an active level. */
  end: ChartInstant | null;
}
export interface MomentumLevelReport {
  segments: MomentumLevelSegment[];
  assumptions: {
    conventionsVersion: string;
    rsiPeriod: number;
    method: 'thresholds' | 'rsiPivots';
    cmoPeriod?: number;
    strength?: number;
    minimumLength?: number;
  };
  diagnostics: { warnings: QuantWarning[] };
}
/** Track independent support and resistance intervals using closing momentum thresholds or confirmed RSI turns. */
export function momentumLevelSegments(input: MomentumLevelSegmentsInput): MomentumLevelReport {
  const name = 'momentumLevelSegments';
  requireArgumentObject(name, 'input', input);
  requireOneOf(input.method, ['thresholds', 'rsiPivots'], name, 'method');
  ensureKnownKeys(name, 'input', input, [
    'bars',
    'method',
    'rsiPeriod',
    ...(input.method === 'thresholds' ? ['cmoPeriod'] : ['strength', 'minimumLength']),
  ]);
  const { bars, rsiPeriod = 9 } = input;
  const timeWarnings = requireChartBars(bars, name);
  requirePeriod(rsiPeriod, name, 'rsiPeriod');
  const closes = bars.map((b) => b.close);
  const momentum = rsi(closes, { period: rsiPeriod });
  const segments: MomentumLevelSegment[] = [];
  const active: Partial<Record<Side, MomentumLevelSegment>> = {};
  function add(side: Side, pivot: number, start: number) {
    const previous = active[side];
    if (previous) previous.end = instant(bars, start);
    const segment = {
      side,
      price: side === 'support' ? bars[pivot]!.low : bars[pivot]!.high,
      pivot: instant(bars, pivot),
      start: instant(bars, start),
      end: null,
    };
    segments.push(segment);
    active[side] = segment;
  }
  const base = { conventionsVersion: CONVENTIONS_VERSION, rsiPeriod, method: input.method };
  if (input.method === 'thresholds') {
    const { cmoPeriod = 3 } = input;
    requirePeriod(cmoPeriod, name, 'cmoPeriod');
    const chande = cmo(closes, { period: cmoPeriod });
    for (let i = 0; i < bars.length; i++) {
      if (momentum[i]! < 25 && chande[i]! > 50) add('support', i, i);
      if (momentum[i]! > 75 && chande[i]! < -50) add('resistance', i, i);
    }
    return {
      segments,
      assumptions: { ...base, cmoPeriod },
      diagnostics: { warnings: [...timeWarnings] },
    };
  }
  const { strength = 2, minimumLength = 3 } = input;
  requirePeriod(strength, name, 'strength');
  requirePeriod(minimumLength, name, 'minimumLength');
  // Drop RSI warmup before asking the common strict swing rule to find extrema.
  const first = momentum.findIndex(Number.isFinite);
  const ready =
    first < 0
      ? []
      : momentum.slice(first).map((value) => ({ high: value, low: value, close: value }));
  const pivots = swings(ready, { strength });
  for (const [points, side] of [
    [pivots.lows, 'support'],
    [pivots.highs, 'resistance'],
  ] as const)
    for (const point of points) {
      const i = first + point.index;
      add(side, i, i + strength);
    }
  // Qualifying requires observing minimumLength active bars. Delay visibility to that bar.
  const qualified = segments.filter(
    (s) => (s.end?.index ?? bars.length) - s.start.index >= minimumLength,
  );
  for (const s of qualified) s.start = instant(bars, s.start.index + minimumLength - 1);
  qualified.sort((a, b) => a.start.index - b.start.index);
  return {
    segments: qualified,
    assumptions: { ...base, strength, minimumLength },
    diagnostics: { warnings: [...timeWarnings, ...pivots.diagnostics.warnings] },
  };
}
