import { ErrorCode, InputError } from '@totalfinance/core';
import * as metadata from './builtin-metadata.js';
import { withBuiltinMetadata, type BuiltinIndicatorMetadata } from './indicator-metadata.js';
import {
  makeIndicator,
  readSnapshot,
  snapshotOf,
  type BarInput,
  type Indicator,
  type IndicatorStream,
  type SnapshotState,
  type TechnicalAnalysisSnapshot,
} from './framework.js';
import { difference } from './features-ext.js';
import { ema, rma, sma } from './moving-averages.js';
import { rollingMax, rollingMin, rollingMinMax, rollingSum } from './statistics.js';
import { requireSnapshotArrayCardinality } from './snapshot-cardinality.js';
import { awesomeOscillator } from './oscillators.js';
import { requireBar, requireFinite, requirePeriod } from './validate.js';

function stochasticPercent(
  value: number,
  { min: low, max: high }: { min: number; max: number },
): number {
  return high === low ? 50 : ((value - low) / (high - low)) * 100;
}

class DisplacedAverage {
  private average;
  private pending: number[] = [];
  constructor(
    period: number,
    private readonly offset: number,
  ) {
    this.average = rma.stream({ period });
    requirePeriod(offset, 'williamsAlligator', 'offset', 0);
  }
  static stream(p: { period: number; offset: number }): DisplacedAverage {
    return new DisplacedAverage(p.period, p.offset);
  }
  next(input: number): number | null {
    const value = this.average.next(input);
    if (value === null) return null;
    this.pending.push(value);
    return this.pending.length > this.offset ? this.pending.shift()! : null;
  }
  toJSON(): TechnicalAnalysisSnapshot {
    return snapshotOf('displacedAverage', {
      average: this.average.toJSON(),
      offset: this.offset,
      pending: [...this.pending],
    });
  }
  static fromJSON(snapshot: TechnicalAnalysisSnapshot): DisplacedAverage {
    requireSnapshotArrayCardinality(snapshot, 'displacedAverage', 'pending', {
      maximumLengthField: 'offset',
      unit: 'delayed values',
    });
    const state = readSnapshot(snapshot, 'displacedAverage');
    const result = new DisplacedAverage(1, state.integer('offset'));
    result.average = rma.fromJSON(state.child('average'));
    result.pending = state.numbers('pending');
    if (result.offset === 0 && result.pending.length !== 0)
      throw new InputError(
        'williamsAlligator: a zero plotting offset cannot have delayed values.',
        { code: ErrorCode.SnapshotWrongShape },
      );
    return result;
  }
}

interface Serializable {
  toJSON(): TechnicalAnalysisSnapshot;
}
type UseChild = <Parameters, Stream extends Serializable>(
  name: string,
  indicator: {
    stream(parameters: Parameters): Stream;
    fromJSON(snapshot: TechnicalAnalysisSnapshot): Stream;
  },
  parameters: Parameters,
) => Stream;

/** A composed study persists exactly its named child streams and last output. Its calculation
 * closure runs identically when constructed from parameters and when resumed from a snapshot. */
function composedStudy<P extends object, I, O>(
  name: string,
  metadata: BuiltinIndicatorMetadata,
  nan: () => O,
  build: (parameters: Partial<P>, use: UseChild) => (input: I) => O | null,
): Indicator<P, I, O> {
  function create(parameters: Partial<P>, state?: SnapshotState): IndicatorStream<I, O> {
    const children: Record<string, Serializable> = {};
    const use: UseChild = (key, indicator, params) => {
      const stream = state ? indicator.fromJSON(state.child(key)) : indicator.stream(params);
      children[key] = stream;
      return stream;
    };
    const calculate = build(parameters, use);
    let value: O | null = state?.cached<O>('value') ?? null;
    return {
      get value() {
        return value;
      },
      next(input) {
        if (metadata.inputs === 'bars') requireBar(input, name, 'bar');
        else
          requireFinite(
            input as number,
            name,
            name === 'mcClellanOscillator' ? 'netAdvances' : 'value',
          );
        value = calculate(input);
        return value;
      },
      toJSON() {
        const snapshots = Object.fromEntries(
          Object.entries(children).map(([key, child]) => [key, child.toJSON()]),
        );
        return snapshotOf(name, { ...snapshots, value });
      },
    };
  }
  return withBuiltinMetadata(
    makeIndicator<P, I, O>(
      (p) => create(p),
      (snapshot) => create({}, readSnapshot(snapshot, name)),
      nan,
    ),
    metadata,
  );
}

export interface StochasticMomentumIndexParameters {
  period?: number;
  smooth?: number;
  signal?: number;
}
export interface StochasticMomentumIndexPoint {
  smi: number;
  signal: number | null;
}

/** Classic Blau SMI in percent of half-range; signal is an EMA of the SMI. */
export const stochasticMomentumIndex = /* @__PURE__ */ composedStudy<
  StochasticMomentumIndexParameters,
  BarInput,
  StochasticMomentumIndexPoint
>(
  'stochasticMomentumIndex',
  metadata.stochasticMomentumIndexMetadata,
  () => ({ smi: NaN, signal: NaN }),
  (parameters, use) => {
    const period = requirePeriod(
      parameters.period ?? metadata.stochasticMomentumIndexMetadata.defaults.period,
      'stochasticMomentumIndex',
      'period',
    );
    const smooth = requirePeriod(
      parameters.smooth ?? metadata.stochasticMomentumIndexMetadata.defaults.smooth,
      'stochasticMomentumIndex',
      'smooth',
    );
    const signal = requirePeriod(
      parameters.signal ?? metadata.stochasticMomentumIndexMetadata.defaults.signal,
      'stochasticMomentumIndex',
      'signal',
    );
    const highestStream = use('highest', rollingMax, { period });
    const lowestStream = use('lowest', rollingMin, { period });
    const distanceStream = use('distance', ema, { period: smooth });
    const distanceAgainStream = use('distanceAgain', ema, { period: smooth });
    const rangeStream = use('range', ema, { period: smooth });
    const rangeAgainStream = use('rangeAgain', ema, { period: smooth });
    const signalStream = use('signal', ema, { period: signal });
    return (bar) => {
      const high = highestStream.next(bar.high);
      const low = lowestStream.next(bar.low);
      if (high === null || low === null) return null;
      const midpoint = high / 2 + low / 2;
      const distance = distanceStream.next(bar.close - midpoint);
      const range = rangeStream.next(high / 2 - low / 2);
      if (distance === null || range === null) return null;
      const numerator = distanceAgainStream.next(distance);
      const denominator = rangeAgainStream.next(range);
      if (numerator === null || denominator === null) return null;
      const smi = denominator === 0 ? 0 : (numerator / denominator) * 100;
      return { smi, signal: signalStream.next(smi) };
    };
  },
);

export interface DoubleSmoothedStochasticsParameters {
  period?: number;
  smooth?: number;
  trigger?: number;
}
export interface DoubleSmoothedStochasticsPoint {
  dss: number;
  trigger: number | null;
}

/** Bressert double-smoothed stochastics (0–100) and EMA trigger. */
export const doubleSmoothedStochastics = /* @__PURE__ */ composedStudy<
  DoubleSmoothedStochasticsParameters,
  BarInput,
  DoubleSmoothedStochasticsPoint
>(
  'doubleSmoothedStochastics',
  metadata.doubleSmoothedStochasticsMetadata,
  () => ({ dss: NaN, trigger: NaN }),
  (parameters, use) => {
    const period = requirePeriod(
      parameters.period ?? metadata.doubleSmoothedStochasticsMetadata.defaults.period,
      'doubleSmoothedStochastics',
      'period',
    );
    const smooth = requirePeriod(
      parameters.smooth ?? metadata.doubleSmoothedStochasticsMetadata.defaults.smooth,
      'doubleSmoothedStochastics',
      'smooth',
    );
    const trigger = requirePeriod(
      parameters.trigger ?? metadata.doubleSmoothedStochasticsMetadata.defaults.trigger,
      'doubleSmoothedStochastics',
      'trigger',
    );
    const highestStream = use('highest', rollingMax, { period });
    const lowestStream = use('lowest', rollingMin, { period });
    const firstStream = use('first', ema, { period: smooth });
    const rangeStream = use('range', rollingMinMax, { period });
    const secondStream = use('second', ema, { period: smooth });
    const triggerStream = use('trigger', ema, { period: trigger });
    return (bar) => {
      const high = highestStream.next(bar.high);
      const low = lowestStream.next(bar.low);
      if (high === null || low === null) return null;
      const first = firstStream.next(stochasticPercent(bar.close, { min: low, max: high }));
      if (first === null) return null;
      const range = rangeStream.next(first);
      if (range === null) return null;
      const dss = secondStream.next(stochasticPercent(first, range));
      return dss === null ? null : { dss, trigger: triggerStream.next(dss) };
    };
  },
);

export interface IntradayMomentumIndexParameters {
  period?: number;
}

/** Chande IMI from rolling candle-body gains and losses; open is required. */
export const intradayMomentumIndex = /* @__PURE__ */ composedStudy<
  IntradayMomentumIndexParameters,
  BarInput & { open: number },
  number
>(
  'intradayMomentumIndex',
  metadata.intradayMomentumIndexMetadata,
  () => NaN,
  (parameters, use) => {
    const period = requirePeriod(
      parameters.period ?? metadata.intradayMomentumIndexMetadata.defaults.period,
      'intradayMomentumIndex',
      'period',
    );
    const gainsStream = use('gains', rollingSum, { period });
    const movementStream = use('movement', rollingSum, { period });
    return (bar) => {
      const body = bar.close - requireFinite(bar.open, 'intradayMomentumIndex', 'bar.open');
      const gains = gainsStream.next(Math.max(0, body));
      const movement = movementStream.next(Math.abs(body));
      return gains === null || movement === null
        ? null
        : movement === 0
          ? 50
          : (gains / movement) * 100;
    };
  },
);

export interface AcceleratorOscillatorParameters {
  fast?: number;
  slow?: number;
  signal?: number;
}

/** Bill Williams Accelerator Oscillator, in price units. */
export const acceleratorOscillator = /* @__PURE__ */ composedStudy<
  AcceleratorOscillatorParameters,
  BarInput,
  number
>(
  'acceleratorOscillator',
  metadata.acceleratorOscillatorMetadata,
  () => NaN,
  (parameters, use) => {
    const fast = requirePeriod(
      parameters.fast ?? metadata.acceleratorOscillatorMetadata.defaults.fast,
      'acceleratorOscillator',
      'fast',
    );
    const slow = requirePeriod(
      parameters.slow ?? metadata.acceleratorOscillatorMetadata.defaults.slow,
      'acceleratorOscillator',
      'slow',
    );
    const signal = requirePeriod(
      parameters.signal ?? metadata.acceleratorOscillatorMetadata.defaults.signal,
      'acceleratorOscillator',
      'signal',
    );
    if (fast >= slow)
      throw new InputError('acceleratorOscillator: fast must be shorter than slow.', {
        code: ErrorCode.InputOutOfRange,
      });
    const awesomeStream = use('awesome', awesomeOscillator, { fast, slow });
    const averageStream = use('average', sma, { period: signal });
    return (bar) => {
      const awesome = awesomeStream.next(bar);
      if (awesome === null) return null;
      const average = averageStream.next(awesome);
      return average === null ? null : awesome - average;
    };
  },
);

export interface AverageDailyRangeParameters {
  period?: number;
}
export interface AverageDailyRangePoint {
  averageRange: number;
  averageRangePercent: number | null;
  currentRange: number;
  rangeUsedPercent: number | null;
}

/** Average preceding daily high-low range, average range as a percent of each low, and current range usage. */
export const averageDailyRange = /* @__PURE__ */ composedStudy<
  AverageDailyRangeParameters,
  BarInput,
  AverageDailyRangePoint
>(
  'averageDailyRange',
  metadata.averageDailyRangeMetadata,
  () => ({ averageRange: NaN, averageRangePercent: NaN, currentRange: NaN, rangeUsedPercent: NaN }),
  (parameters, use) => {
    const period = requirePeriod(
      parameters.period ?? metadata.averageDailyRangeMetadata.defaults.period,
      'averageDailyRange',
      'period',
    );
    const rangesStream = use('ranges', sma, { period });
    const relativeRangesStream = use('relativeRanges', sma, { period });
    return (bar) => {
      const averageRange = rangesStream.value;
      const averageRangePercent = relativeRangesStream.value;
      const range = bar.high - bar.low;
      rangesStream.next(range);
      relativeRangesStream.next(bar.low === 0 ? NaN : (range / bar.low) * 100);
      if (averageRange === null || averageRangePercent === null) return null;
      return {
        averageRange,
        averageRangePercent: Number.isNaN(averageRangePercent) ? null : averageRangePercent,
        currentRange: range,
        rangeUsedPercent: averageRange === 0 ? null : (range / averageRange) * 100,
      };
    };
  },
);

export interface WilliamsAlligatorParameters {
  jawPeriod?: number;
  teethPeriod?: number;
  lipsPeriod?: number;
  jawOffset?: number;
  teethOffset?: number;
  lipsOffset?: number;
}
export interface WilliamsAlligatorPoint {
  jaw: number | null;
  teeth: number | null;
  lips: number | null;
}

/** Williams Alligator jaw, teeth and lips, aligned to the plotted bar using only prior observations. */
export const williamsAlligator = /* @__PURE__ */ composedStudy<
  WilliamsAlligatorParameters,
  BarInput,
  WilliamsAlligatorPoint
>(
  'williamsAlligator',
  metadata.williamsAlligatorMetadata,
  () => ({ jaw: NaN, teeth: NaN, lips: NaN }),
  (parameters, use) => {
    const jawPeriod = requirePeriod(
      parameters.jawPeriod ?? metadata.williamsAlligatorMetadata.defaults.jawPeriod,
      'williamsAlligator',
      'jawPeriod',
    );
    const teethPeriod = requirePeriod(
      parameters.teethPeriod ?? metadata.williamsAlligatorMetadata.defaults.teethPeriod,
      'williamsAlligator',
      'teethPeriod',
    );
    const lipsPeriod = requirePeriod(
      parameters.lipsPeriod ?? metadata.williamsAlligatorMetadata.defaults.lipsPeriod,
      'williamsAlligator',
      'lipsPeriod',
    );
    const jawOffset = requirePeriod(
      parameters.jawOffset ?? metadata.williamsAlligatorMetadata.defaults.jawOffset,
      'williamsAlligator',
      'jawOffset',
      0,
    );
    const teethOffset = requirePeriod(
      parameters.teethOffset ?? metadata.williamsAlligatorMetadata.defaults.teethOffset,
      'williamsAlligator',
      'teethOffset',
      0,
    );
    const lipsOffset = requirePeriod(
      parameters.lipsOffset ?? metadata.williamsAlligatorMetadata.defaults.lipsOffset,
      'williamsAlligator',
      'lipsOffset',
      0,
    );
    const jawStream = use('jaw', DisplacedAverage, { period: jawPeriod, offset: jawOffset });
    const teethStream = use('teeth', DisplacedAverage, {
      period: teethPeriod,
      offset: teethOffset,
    });
    const lipsStream = use('lips', DisplacedAverage, { period: lipsPeriod, offset: lipsOffset });
    return (bar) => {
      const median = bar.high / 2 + bar.low / 2;
      const jaw = jawStream.next(median);
      const teeth = teethStream.next(median);
      const lips = lipsStream.next(median);
      if (jaw === null && teeth === null && lips === null) return null;
      return { jaw, teeth, lips };
    };
  },
);

export interface McClellanOscillatorParameters {
  fast?: number;
  slow?: number;
}

/** McClellan breadth oscillator from a supplied daily net-advances series. */
export const mcClellanOscillator = /* @__PURE__ */ composedStudy<
  McClellanOscillatorParameters,
  number,
  number
>(
  'mcClellanOscillator',
  metadata.mcClellanOscillatorMetadata,
  () => NaN,
  (parameters, use) => {
    const fast = requirePeriod(
      parameters.fast ?? metadata.mcClellanOscillatorMetadata.defaults.fast,
      'mcClellanOscillator',
      'fast',
    );
    const slow = requirePeriod(
      parameters.slow ?? metadata.mcClellanOscillatorMetadata.defaults.slow,
      'mcClellanOscillator',
      'slow',
    );
    if (fast >= slow)
      throw new InputError('mcClellanOscillator: fast must be shorter than slow.', {
        code: ErrorCode.InputOutOfRange,
      });
    const fastStream = use('fast', ema, { period: fast });
    const slowStream = use('slow', ema, { period: slow });
    return (net) => {
      const fast = fastStream.next(net);
      const slow = slowStream.next(net);
      return fast === null || slow === null ? null : fast - slow;
    };
  },
);

/** Average direction of consecutive changes, from −1 to 1. */
export const priceDirectionBalance = /* @__PURE__ */ composedStudy<
  { period?: number },
  number,
  number
>(
  'priceDirectionBalance',
  metadata.priceDirectionBalanceMetadata,
  () => NaN,
  (p, use) => {
    const period = requirePeriod(p.period ?? 5, 'priceDirectionBalance', 'period');
    const changes = use('change', difference, { period: 1 });
    const average = use('average', sma, { period });
    return (value) => {
      const delta = changes.next(value);
      return delta === null ? null : average.next(Math.sign(delta));
    };
  },
);
/** Strict single-candle opening Marubozu. Requires an observed open. */
export const openingMarubozu = /* @__PURE__ */ composedStudy<
  Record<string, never>,
  BarInput & { open: number },
  number
>(
  'openingMarubozu',
  metadata.openingMarubozuMetadata,
  () => NaN,
  () => (bar) => {
    const open = requireFinite(bar.open, 'openingMarubozu', 'open');
    return bar.close > open && bar.low === open
      ? 100
      : bar.close < open && bar.high === open
        ? -100
        : 0;
  },
);
