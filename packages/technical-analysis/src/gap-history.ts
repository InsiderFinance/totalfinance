import {
  chartStudyReport,
  instant,
  validateChartInput,
  type ChartInstant,
  type ChartStudyReport,
} from './chart-data.js';
import { fairValueGaps } from './price-action-ext.js';
import type { TimeBar } from './resample.js';
import { requireInRange, requireOneOf } from './validate.js';

export interface GapZone {
  direction: 'bullish' | 'bearish';
  bottom: number;
  top: number;
  middle: ChartInstant;
  confirmedAt: ChartInstant;
}
export interface FairValueGapHistoryPoint {
  at: ChartInstant;
  created: GapZone | null;
  filled: GapZone[];
  bullishCount: number;
  bearishCount: number;
  latestBullish: GapZone | null;
  latestBearish: GapZone | null;
}
interface GapRules {
  fillMode: 'wick' | 'close';
  minimumGapPercent: number;
}

/** Aligned gap creation and fill events with the latest open zone on each side. */
export function fairValueGapHistory(input: {
  /** Closed candles in chronological order. */
  bars: readonly TimeBar[];
  /** `'wick'` fills when a wick reaches the far edge; `'close'` needs a close beyond it. Default `'wick'`. */
  fillMode?: 'wick' | 'close';
  /** Minimum gap width as a percentage of the middle candle's absolute close, 0 to 100. Default 0. */
  minimumGapPercent?: number;
}): ChartStudyReport<FairValueGapHistoryPoint[], GapRules> {
  const name = 'fairValueGapHistory';
  const timeWarnings = validateChartInput(name, input, ['fillMode', 'minimumGapPercent']);
  const { bars, fillMode = 'wick', minimumGapPercent = 0 } = input;
  requireOneOf(fillMode, ['wick', 'close'], name, 'fillMode');
  requireInRange(minimumGapPercent, name, 'minimumGapPercent', 0, 100);
  const detector = fairValueGaps.stream({});
  let bullish: GapZone[] = [],
    bearish: GapZone[] = [];
  let highestBullishEdge = -Infinity,
    lowestBearishEdge = Infinity;
  const points = bars.map((bar, index) => {
    const filled: GapZone[] = [];
    const retain = (gap: GapZone) => {
      const hit =
        gap.direction === 'bullish'
          ? fillMode === 'wick'
            ? bar.low <= gap.bottom
            : bar.close < gap.bottom
          : fillMode === 'wick'
            ? bar.high >= gap.top
            : bar.close > gap.top;
      if (hit) filled.push(gap);
      return !hit;
    };
    // A continuing trend may leave thousands of gaps open. An untouched side needs no rescan.
    if ((fillMode === 'wick' ? bar.low : bar.close) <= highestBullishEdge) {
      bullish = bullish.filter(retain);
      highestBullishEdge = bullish.reduce((edge, g) => Math.max(edge, g.bottom), -Infinity);
    }
    if ((fillMode === 'wick' ? bar.high : bar.close) >= lowestBearishEdge) {
      bearish = bearish.filter(retain);
      lowestBearishEdge = bearish.reduce((edge, g) => Math.min(edge, g.top), Infinity);
    }
    const signal = detector.next(bar);
    const at = instant(bars, index);
    let created: GapZone | null = null;
    if (signal && signal.direction !== 0) {
      const middle = bars[index - 1]!;
      const width = signal.top - signal.bottom;
      if (
        minimumGapPercent === 0 ||
        (middle.close !== 0 && (width / Math.abs(middle.close)) * 100 >= minimumGapPercent)
      ) {
        created = {
          direction: signal.direction > 0 ? 'bullish' : 'bearish',
          bottom: signal.bottom,
          top: signal.top,
          middle: instant(bars, index - 1),
          confirmedAt: at,
        };
        if (created.direction === 'bullish') {
          bullish.push(created);
          highestBullishEdge = Math.max(highestBullishEdge, created.bottom);
        } else {
          bearish.push(created);
          lowestBearishEdge = Math.min(lowestBearishEdge, created.top);
        }
      }
    }
    return {
      at,
      created,
      filled,
      bullishCount: bullish.length,
      bearishCount: bearish.length,
      latestBullish: bullish.at(-1) ?? null,
      latestBearish: bearish.at(-1) ?? null,
    };
  });
  return chartStudyReport(name, points, { fillMode, minimumGapPercent }, timeWarnings);
}
