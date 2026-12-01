import { ensureKnownKeys, ErrorCode, InputError, requireArgumentObject } from '@totalfinance/core';
import {
  chartStudyReport,
  instant,
  validateChartInput,
  type ChartInstant,
  type ChartStudyReport,
} from './chart-data.js';
import { utcPeriodStart, type CalendarAnchor } from './session-history.js';
import type { TimeBar } from './resample.js';
import {
  requireBooleanWhenPresent,
  requireInRange,
  requireNonNegative,
  requireOneOf,
  requirePeriod,
} from './validate.js';

type VolumeBar = TimeBar & { volume: number };
type VolumeSource =
  | { method: 'taker'; bars: readonly (VolumeBar & { takerBuyVolume: number })[] }
  | { method: 'closeLocation'; bars: readonly VolumeBar[] }
  | {
      method: 'classified';
      bars: readonly (VolumeBar & { buyVolume: number; sellVolume: number })[];
    };
interface SideVolumes {
  totalVolume: number;
  buyVolume: number;
  sellVolume: number;
}
interface SplitVolumes extends SideVolumes {
  buyPercent: number;
  sellPercent: number;
}
type VolumeWindow = { aggregation: 'sum' | 'mean'; period: number };
export type CandleVolumeSplitInput = VolumeSource & { window?: VolumeWindow };
export type AnchoredVolumeDeltaInput = VolumeSource & {
  anchor: CalendarAnchor | 'none';
  firstAnchorFromStart?: boolean;
};
type VolumeMethod = VolumeSource['method'];

function sides(input: VolumeSource, name: string): SideVolumes[] {
  requireOneOf(input.method, ['taker', 'classified', 'closeLocation'], name, 'method');
  return input.bars.map((bar, index) => {
    const totalVolume = requireNonNegative(bar.volume, name, 'volume');
    let buyVolume: number;
    let sellVolume: number | undefined;
    if (input.method === 'taker')
      buyVolume = requireInRange(
        input.bars[index]!.takerBuyVolume,
        name,
        'takerBuyVolume',
        0,
        totalVolume,
      );
    else if (input.method === 'classified') {
      const row = input.bars[index]!;
      buyVolume = requireInRange(row.buyVolume, name, 'buyVolume', 0, totalVolume);
      sellVolume = requireInRange(row.sellVolume, name, 'sellVolume', 0, totalVolume);
      if (Math.abs(buyVolume + sellVolume - totalVolume) > Number.EPSILON * 4 * totalVolume)
        throw new InputError(
          name + ': classified buyVolume and sellVolume must account for all supplied volume.',
          { code: ErrorCode.InputOutOfRange, context: { index } },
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
/** Per-bar or rolling volume-weighted split, with an explicit source for aggressor side. */
export function candleVolumeSplit(
  input: CandleVolumeSplitInput,
): ChartStudyReport<
  (SplitVolumes | null)[],
  { method: VolumeMethod; window: VolumeWindow | null }
> {
  const name = 'candleVolumeSplit';
  validateChartInput(name, input, ['method', 'window']);
  const { window } = input;
  if (window !== undefined) {
    requireArgumentObject(name, 'window', window);
    ensureKnownKeys(name, 'window', window, ['aggregation', 'period']);
    requireOneOf(window.aggregation, ['sum', 'mean'], name, 'window.aggregation');
    requirePeriod(window.period, name, 'window.period');
  }
  const rows = sides(input, name);
  if (!window)
    return chartStudyReport(name, rows.map(proportions), { method: input.method, window: null });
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
  return chartStudyReport(name, points, { method: input.method, window: { ...window } });
}
export interface CandleDeltaPoint extends SideVolumes {
  at: ChartInstant;
  delta: number;
  deltaPercent: number;
  cumulativeDelta: number | null;
  anchorStartMs: number | null;
}
/** Cumulative signed volume across UTC calendar periods. The initial partial anchor is explicit. */
export function anchoredVolumeDelta(
  input: AnchoredVolumeDeltaInput,
): ChartStudyReport<
  CandleDeltaPoint[],
  { method: VolumeMethod; anchor: CalendarAnchor | 'none'; firstAnchorFromStart: boolean }
> {
  const name = 'anchoredVolumeDelta';
  validateChartInput(name, input, ['method', 'anchor', 'firstAnchorFromStart']);
  const { anchor, firstAnchorFromStart = false } = input;
  requireOneOf(anchor, ['none', 'hour', 'day', 'week', 'month', 'year'], name, 'anchor');
  requireBooleanWhenPresent(firstAnchorFromStart, name, 'firstAnchorFromStart');
  let previous: number | null = null,
    known = anchor === 'none',
    sum = 0;
  const points = sides(input, name).map((row, i) => {
    const at = instant(input.bars, i),
      anchorStartMs = anchor === 'none' ? null : utcPeriodStart(at.timestampMs, anchor, name);
    if (anchorStartMs !== previous) {
      known = i > 0 || firstAnchorFromStart || anchorStartMs === at.timestampMs;
      sum = 0;
      previous = anchorStartMs;
    }
    const delta = row.buyVolume - row.sellVolume;
    sum += delta;
    return {
      ...row,
      at,
      delta,
      deltaPercent: row.totalVolume === 0 ? 0 : 100 * (delta / row.totalVolume),
      cumulativeDelta: known ? sum : null,
      anchorStartMs,
    };
  });
  return chartStudyReport(name, points, { method: input.method, anchor, firstAnchorFromStart });
}
