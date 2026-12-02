import {
  assertFiniteValue,
  CONVENTIONS_VERSION,
  ensureKnownKeys,
  ErrorCode,
  InputError,
  requireArgumentObject,
  requireFiniteFields,
  type QuantWarning,
} from '@totalfinance/core';
import { requireChartBars, unixSecondsWarnings } from './chart-data.js';
import { tickVolumeProfile, type Trade } from './microstructure.js';
import type { TimeBar } from './resample.js';
import { requireInRange, requireOneOf, requirePeriod } from './validate.js';
import { volumeProfile } from './volume-core.js';

export type HighVolumeNodesInput = {
  /** Equal-width price bins between the window's lowest and highest price. Default 24. */
  bins?: number;
  /** Peak floor as a fraction of the largest bin, from 0 to 1. Default 0.5. */
  minimumPeakFraction?: number;
} & (
  | {
      /** Allocate each bar's volume across bins by high–low overlap. */
      source: 'bars';
      bars: readonly (TimeBar & { volume: number })[];
    }
  | {
      /** Allocate each print's size to the bin holding its price. `time` is Unix milliseconds. */
      source: 'trades';
      trades: readonly (Trade & { time: number })[];
    }
);
export interface HighVolumeNodeReport {
  nodes: { low: number; high: number; midpoint: number; peakBinVolume: number; volume: number }[];
  window: { observations: number; startTimestampMs: number | null; endTimestampMs: number | null };
  assumptions: {
    conventionsVersion: string;
    method: 'barRangeOverlap' | 'tradePrice';
    bins: number;
    minimumPeakFraction: number;
  };
  diagnostics: { warnings: QuantWarning[] };
}

/**
 * Positive local peaks by price. A flat-topped peak is one node; bins within a relative 1e-9 of the
 * largest bin count as equal. The fraction is relative to the largest bin.
 */
export function highVolumeNodes(input: HighVolumeNodesInput): HighVolumeNodeReport {
  const name = 'highVolumeNodes';
  requireArgumentObject(name, 'input', input);
  requireOneOf(input.source, ['bars', 'trades'], name, 'source');
  ensureKnownKeys(name, 'input', input, [
    'source',
    'bins',
    'minimumPeakFraction',
    input.source === 'bars' ? 'bars' : 'trades',
  ]);
  const { bins = 24, minimumPeakFraction = 0.5 } = input;
  requirePeriod(bins, name, 'bins');
  requireInRange(minimumPeakFraction, name, 'minimumPeakFraction', 0, 1);
  function buildProfile() {
    if (input.source === 'bars') {
      const timeWarnings = requireChartBars(input.bars, name);
      for (const bar of input.bars)
        requireFiniteFields(name, bar, ['volume'], {
          exampleCall: "highVolumeNodes({ source: 'bars', bars })",
        });
      const singlePrice = input.bars.every((b) => b.high === input.bars[0]?.low && b.low === b.high)
        ? input.bars[0]?.low
        : undefined;
      return {
        timeWarnings,
        singlePrice,
        profile: volumeProfile(input.bars, { bins }),
        window: {
          observations: input.bars.length,
          startTimestampMs: input.bars[0]?.timestampMs ?? null,
          endTimestampMs: input.bars.at(-1)?.timestampMs ?? null,
        },
      };
    }
    const profile = tickVolumeProfile(input.trades, { bins });
    for (const [index, trade] of input.trades.entries()) {
      requireFiniteFields(name, trade, ['time'], {
        exampleCall: "highVolumeNodes({ source: 'trades', trades })",
      });
      if (
        !Number.isSafeInteger(trade.time) ||
        (index > 0 && trade.time < input.trades[index - 1]!.time)
      )
        throw new InputError(
          'highVolumeNodes: trade times must be nondecreasing integer epoch milliseconds.',
          { code: ErrorCode.InputOutOfRange, context: { index } },
        );
    }
    const timeWarnings = unixSecondsWarnings(
      name,
      'trades[].time',
      input.trades.map((trade) => trade.time),
    );
    const singlePrice = input.trades.every((t) => t.price === input.trades[0]?.price)
      ? input.trades[0]?.price
      : undefined;
    return {
      timeWarnings,
      singlePrice,
      profile,
      window: {
        observations: input.trades.length,
        startTimestampMs: input.trades[0]?.time ?? null,
        endTimestampMs: input.trades.at(-1)?.time ?? null,
      },
    };
  }
  const { timeWarnings, singlePrice, profile, window } = buildProfile();
  const buckets = profile.bins;
  const largest = buckets.reduce((peak, b) => Math.max(peak, b.volume), 0);
  // Bin volumes come from floating-point overlap fractions. Treat volumes within a relative 1e-9 of
  // the largest bin as equal, so rounding noise cannot split a flat plateau into a false peak.
  const tolerance = largest * 1e-9;
  const nodes: HighVolumeNodeReport['nodes'] = [];
  for (let i = 0; i < buckets.length; i++) {
    const first = i,
      peak = buckets[i]!.volume;
    let peakBinVolume = peak,
      volume = peak;
    while (i + 1 < buckets.length && Math.abs(buckets[i + 1]!.volume - peak) <= tolerance) {
      i++;
      peakBinVolume = Math.max(peakBinVolume, buckets[i]!.volume);
      volume += buckets[i]!.volume;
    }
    if (
      peak <= tolerance ||
      peak < minimumPeakFraction * largest - tolerance ||
      (buckets[first - 1]?.volume ?? 0) >= peak - tolerance ||
      (buckets[i + 1]?.volume ?? 0) >= peak - tolerance
    )
      continue;
    const low = singlePrice ?? buckets[first]!.low,
      high = singlePrice ?? buckets[i]!.high;
    nodes.push({ low, high, midpoint: low / 2 + high / 2, peakBinVolume, volume });
  }
  const result: HighVolumeNodeReport = {
    nodes,
    window,
    assumptions: {
      conventionsVersion: CONVENTIONS_VERSION,
      method: input.source === 'bars' ? 'barRangeOverlap' : 'tradePrice',
      bins,
      minimumPeakFraction,
    },
    diagnostics: { warnings: [...timeWarnings, ...profile.diagnostics.warnings] },
  };
  assertFiniteValue(name, result);
  return result;
}
