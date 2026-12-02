/**
 * The TAAPI endpoint catalog in code: every name in TAAPI's December 1, 2026 directory, and what
 * this SDK does with it.
 *
 * - `indicator` names resolve with `resolveIndicator('taapi:<name>')`. `parameters` are the SDK
 *   parameters bound to reproduce the vendor's defaults and units; `evidence` says whether a
 *   published vendor sample was reproduced (`vendorSample`) or only its documented formula
 *   (`definition`).
 * - `report` names are chart reports, not streaming indicators: call `functionName` from
 *   `importPath`.
 * - `withheld` names have no SDK calculation that keeps the vendor's promise, with the reason.
 *
 * Indicator rows derive from `ALIAS_TABLE`, so a mapping has one source of truth. The module holds
 * names and text only; it imports no report function, so it adds no chart code to a bundle.
 */

import { ALIAS_TABLE } from './aliases.js';
import { toArray } from './alias-names.js';
import { ErrorCode, InputError } from '@totalfinance/core';
import type { IndicatorCategory } from './registry.js';
import { EXTERNAL_PARAMETER_BINDINGS } from './vendor-bindings.js';

/** How a mapping was checked: a reproduced published vendor value, or the vendor's documented formula. */
export type VendorEvidence = 'vendorSample' | 'definition';

interface VendorEndpointBase {
  /** Qualified name, such as `taapi:bbw`. */
  name: string;
  vendor: 'taapi';
  /** The vendor's endpoint id, such as `bbw`. */
  endpoint: string;
}

/** A vendor endpoint computed by a registered indicator. */
export interface VendorIndicatorEndpoint extends VendorEndpointBase {
  kind: 'indicator';
  /** Canonical registered name. `resolveIndicator(name)` returns it with `parameters` bound. */
  indicator: string;
  /** SDK parameters bound to reproduce the vendor's defaults and units; empty when none are needed. */
  parameters: Readonly<Record<string, unknown>>;
  /** Vendor parameter name → SDK parameter name, where they differ. */
  parameterNames: Readonly<Record<string, string>>;
  evidence: VendorEvidence;
  note?: string;
}

/** A vendor endpoint answered by a chart report function rather than a streaming indicator. */
export interface VendorReportEndpoint extends VendorEndpointBase {
  kind: 'report';
  /** The exported function to call. */
  functionName: string;
  importPath: string;
  /** How to get the vendor's answer from the report. */
  usage: string;
  /** Plain-language search terms. */
  keywords: readonly string[];
  category: Extract<IndicatorCategory, 'price-action' | 'volume' | 'transform'>;
  evidence: VendorEvidence;
  /** True for a vendor name used by TAAPI but absent from its dated directory. */
  outsideDirectory?: boolean;
}

/** A vendor endpoint without an SDK calculation that keeps the vendor's promise. */
export interface VendorWithheldEndpoint extends VendorEndpointBase {
  kind: 'withheld';
  reason: string;
  /** SDK calculations to consider instead. */
  alternatives: readonly string[];
}

export type VendorEndpoint =
  | VendorIndicatorEndpoint
  | VendorReportEndpoint
  | VendorWithheldEndpoint;

const IMPORT_PATH = '@insiderfinance/totalfinance/technical-analysis';

type ReportRow = [
  endpoint: string,
  functionName: string,
  usage: string,
  keywords: readonly string[],
  category?: VendorReportEndpoint['category'],
];

const REPORTS: readonly ReportRow[] = [
  [
    'advancedpatternsbearish',
    'chartPatterns',
    'Select results with direction `bearish`.',
    ['chart pattern', 'bearish pattern'],
  ],
  [
    'advancedpatternsbullish',
    'chartPatterns',
    'Select results with direction `bullish`.',
    ['chart pattern', 'bullish pattern'],
  ],
  [
    'candles',
    'columnsFromBars',
    'Read the open, high, low, close and volume columns of your bars.',
    ['ohlcv', 'candles', 'columns'],
    'transform',
  ],
  [
    'cupandhandle',
    'chartPatterns',
    "Set `patterns: ['cupAndHandle']`.",
    ['cup and handle', 'chart pattern'],
  ],
  [
    'cupandhandleinverse',
    'chartPatterns',
    "Set `patterns: ['inverseCupAndHandle']`.",
    ['inverse cup and handle', 'chart pattern'],
  ],
  ['doublebottom', 'chartPatterns', "Set `patterns: ['doubleBottom']`.", ['double bottom']],
  ['doubletop', 'chartPatterns', "Set `patterns: ['doubleTop']`.", ['double top']],
  [
    'fibonacciretracement',
    'fibonacciSwingRetracement',
    'Select an automatic or directed swing and its price levels.',
    ['fibonacci', 'retracement', 'fib levels'],
  ],
  [
    'fvg',
    'fairValueGapHistory',
    'Read created, filled, counts and latest open zones on each bar.',
    ['fair value gap', 'imbalance', 'gap fill'],
  ],
  [
    'headandshoulders',
    'chartPatterns',
    "Set `patterns: ['headAndShoulders']`.",
    ['head and shoulders', 'chart pattern'],
  ],
  [
    'inverseheadandshoulders',
    'chartPatterns',
    "Set `patterns: ['inverseHeadAndShoulders']`.",
    ['inverse head and shoulders', 'chart pattern'],
  ],
  [
    'momentumsr',
    'momentumLevelSegments',
    "Use `method: 'rsiPivots'`.",
    ['momentum support resistance', 'rsi pivot levels'],
  ],
  [
    'pivotpoints',
    'pivots',
    "Call `pivots(priorBar, 'traditional')` with the prior candle for R1–R5 and S1–S5, or choose another method such as `'fibonacci'`.",
    ['pivot points', 'floor pivots'],
  ],
  [
    'prevhl',
    'sessionRangeHistory',
    'Group by UTC day or week, a US equities venue, or supplied exchange sessions.',
    ['previous high', 'previous low', 'prior session', 'previous day', 'session range'],
  ],
  [
    'price',
    'columnsFromBars',
    'Read the latest close: `columnsFromBars(bars).close.at(-1)`.',
    ['latest close', 'last price'],
    'transform',
  ],
  [
    'priorswinghigh',
    'priorSwingLevels',
    'Read the most recent confirmed high and its candle close.',
    ['swing high', 'prior swing'],
  ],
  [
    'priorswinglow',
    'priorSwingLevels',
    'Read the most recent confirmed low and its candle close.',
    ['swing low', 'prior swing'],
  ],
  [
    'resistanceline',
    'clusteredPriceLines',
    'Read the qualifying upper-body price band. It is an as-of snapshot: the band grid spans the whole window, so recompute it on each bar in a backtest.',
    ['resistance line', 'horizontal resistance'],
  ],
  [
    'resistancesegments',
    'momentumLevelSegments',
    "Use `method: 'thresholds'` and select resistance segments.",
    ['resistance segment'],
  ],
  [
    'rsidivergence',
    'rsiPivotDivergences',
    'Return all four event kinds.',
    ['rsi divergence', 'divergence'],
  ],
  [
    'rsidivergencebearish',
    'rsiPivotDivergences',
    "Set `kinds: ['bearish']`.",
    ['bearish divergence'],
  ],
  [
    'rsidivergencebullish',
    'rsiPivotDivergences',
    "Set `kinds: ['bullish']`.",
    ['bullish divergence'],
  ],
  [
    'rsidivergencehiddenbearish',
    'rsiPivotDivergences',
    "Set `kinds: ['hiddenBearish']`.",
    ['hidden bearish divergence', 'hidden divergence'],
  ],
  [
    'rsidivergencehiddenbullish',
    'rsiPivotDivergences',
    "Set `kinds: ['hiddenBullish']`.",
    ['hidden bullish divergence', 'hidden divergence'],
  ],
  [
    'supportline',
    'clusteredPriceLines',
    'Read the qualifying lower-body price band. It is an as-of snapshot: the band grid spans the whole window, so recompute it on each bar in a backtest.',
    ['support line', 'horizontal support'],
  ],
  [
    'supportresistance',
    'supportResistanceEvidence',
    'Read confirmed swing clusters, role, proximity, touches and break history.',
    ['support', 'resistance', 'support and resistance', 'price levels'],
  ],
  [
    'supportsegments',
    'momentumLevelSegments',
    "Use `method: 'thresholds'` and select support segments.",
    ['support segment'],
  ],
  [
    'tdlines',
    'pivots',
    "Call `pivots(priorBar, 'demark')` with the prior candle's actual open.",
    ['demark', 'td lines'],
  ],
  [
    'trendlines',
    'trendlineEvidence',
    'Find confirmed lines with multiple touches.',
    ['trendline', 'trend line'],
  ],
  [
    'triangleascending',
    'chartPatterns',
    "Set `patterns: ['ascendingTriangle']`.",
    ['ascending triangle', 'triangle'],
  ],
  [
    'triangledescending',
    'chartPatterns',
    "Set `patterns: ['descendingTriangle']`.",
    ['descending triangle', 'triangle'],
  ],
  [
    'trianglesymmetricalbearish',
    'chartPatterns',
    "Set `patterns: ['bearishSymmetricalTriangle']`.",
    ['symmetrical triangle', 'triangle'],
  ],
  [
    'trianglesymmetricalbullish',
    'chartPatterns',
    "Set `patterns: ['bullishSymmetricalTriangle']`.",
    ['symmetrical triangle', 'triangle'],
  ],
  [
    'volume',
    'columnsFromBars',
    'Read the volume column: `columnsFromBars(bars).volume`.',
    ['volume column', 'candle volume'],
    'transform',
  ],
  [
    'volumedelta',
    'anchoredVolumeDelta',
    'Choose a volume method and a cumulative reset anchor.',
    ['volume delta', 'cumulative delta', 'cvd'],
    'volume',
  ],
  [
    'volumesplit',
    'candleVolumeSplit',
    'Choose reported taker volume, classified volume or an explicit estimate.',
    ['buy volume', 'sell volume', 'taker volume', 'volume split'],
    'volume',
  ],
  [
    'zigzag',
    'zigzagStructure',
    'Read timestamped swings, the bar that confirmed each one, and their structure.',
    ['zigzag', 'swing structure', 'higher high', 'lower low'],
  ],
];

/** Vendor names TAAPI uses outside its dated directory, kept so search still finds them. */
const OUTSIDE_DIRECTORY: readonly ReportRow[] = [
  [
    'volumeprofile',
    'volumeProfile',
    'Read volume by price bin; `highVolumeNodes` extracts the peaks.',
    ['volume profile', 'volume by price', 'high volume node'],
    'volume',
  ],
  [
    'srl',
    'supportResistanceEvidence',
    'Read confirmed swing clusters as support and resistance lines.',
    ['support resistance lines'],
  ],
];

/**
 * Endpoints whose published vendor values a committed test reproduces on the archived closed
 * BTCUSDT hour (`test/named-studies.test.ts`). TAAPI's other published samples were captured on a
 * forming candle, so they cannot be reproduced from closed data and stay `definition`.
 */
const VENDOR_SAMPLE = new Set(['adr', 'dss', 'williamsalligator']);

const WITHHELD: readonly VendorWithheldEndpoint[] = [
  {
    kind: 'withheld',
    vendor: 'taapi',
    endpoint: 'pd',
    name: 'taapi:pd',
    reason:
      'TAAPI describes pd as price dispersion but publishes a signed −0.6. One sample cannot fix its formula, input price or units.',
    alternatives: ['priceDirectionBalance', 'standardDeviation', 'mad'],
  },
  {
    kind: 'withheld',
    vendor: 'taapi',
    endpoint: 'vidya',
    name: 'taapi:vidya',
    reason:
      "TAAPI's VIDYA scales an EMA by the ratio of short to long standard deviation (short_period, long_period, alpha). This SDK's vidya scales by the Chande Momentum Oscillator, a different quantity.",
    alternatives: ['vidya'],
  },
];

/** Vendor parameter names that differ from the SDK's, by endpoint. */
const PARAMETER_NAMES: Readonly<Record<string, Readonly<Record<string, string>>>> = {
  accosc: { lengthFast: 'fast', lengthSlow: 'slow' },
  adosc: { fastPeriod: 'fast', slowPeriod: 'slow' },
  apo: { fastPeriod: 'fast', slowPeriod: 'slow' },
  bbands: { stddev: 'standardDeviation' },
  bbw: { multiplier: 'standardDeviation' },
  coppockcurve: { wmaLength: 'wma', longRoCLength: 'longRoc', shortRoCLength: 'shortRoc' },
  dss: { pds: 'period', emaLength: 'smooth', triggerLength: 'trigger' },
  eom: { divisor: 'scale' },
  hiloact: { length: 'period' },
  ichimoku: { conversionPeriod: 'conversion', basePeriod: 'base', spanPeriod: 'spanB' },
  keltnerchannels: { atrLength: 'atrPeriod' },
  kvo: { short_period: 'fast', long_period: 'slow' },
  macd: { fastPeriod: 'fast', slowPeriod: 'slow', signalPeriod: 'signal' },
  mcclellan: { fastPeriod: 'fast', slowPeriod: 'slow' },
  ppo: { fastPeriod: 'fast', slowPeriod: 'slow' },
  psar: { start: 'step', increment: 'step', maximum: 'max' },
  rvgi: { length: 'period' },
  sar: { acceleration: 'step', maximum: 'max' },
  smi: { percentageKLength: 'period', percentageDLength: 'smooth', emaLength: 'signal' },
  squeeze: {
    bbLength: 'bollingerBandPeriod',
    bbMult: 'bollingerStandardDeviations',
    kcLength: 'keltnerChannelPeriod',
    kcMult: 'keltnerChannelMultiplier',
  },
  stc: { fastLength: 'fast', slowLength: 'slow', cycleLength: 'cycle' },
  stoch: { kSmooth: 'smoothK' },
  stochf: { fastD_Period: 'dPeriod' },
  stochrsi: { stochasticPeriod: 'stochPeriod' },
  t3: { vFactor: 'volumeFactor' },
  tsi: { longPeriod: 'long', shortPeriod: 'short', signalPeriod: 'signal' },
  ultosc: { timePeriod1: 'short', timePeriod2: 'medium', timePeriod3: 'long' },
  vosc: { short_period: 'fast', long_period: 'slow' },
  williamsalligator: {
    jawsLength: 'jawPeriod',
    teethLength: 'teethPeriod',
    lipsLength: 'lipsPeriod',
    jawsOffset: 'jawOffset',
  },
};

const NOTES: Readonly<Record<string, string>> = {
  apo: "Bound to TAAPI's simple moving averages (maType 0).",
  bbw: 'Bound to percent units, as TAAPI reports them.',
  di: 'Read +DI and −DI from the dmi result.',
  dm: 'Read +DM and −DM from the dmi result.',
  dmi: 'Resolves to adx, which returns ADX with +DI and −DI.',
  fosc: 'Bound to compare the close with the forecast made for that bar one bar earlier.',
  md: 'TAAPI lists no default period, so none is bound; pass period explicitly.',
  psar: 'The SDK uses one acceleration step for the start and the increment. Use psarExt when they differ.',
  mama: 'Bound to close input, as TAAPI and TA-Lib compute it.',
  maxindex: 'Bound to report the zero-based position in the supplied series.',
  minindex: 'Bound to report the zero-based position in the supplied series.',
  minmaxindex: 'Bound to report zero-based positions in the supplied series.',
  ppo: "Bound to TAAPI's simple moving averages (maType 0); the SDK also returns an EMA signal.",
  smi: 'Classic Blau SMI. Bare smi resolves to SMI Ergodic, as in pandas-ta.',
  stoch: "Bound to TAAPI's slow stochastic (%K smoothed over 3 bars).",
  volatility: 'Pass an explicit annualization.',
  vosc: "Bound to TAAPI's simple moving averages of volume.",
  vwap: 'TAAPI anchors to its last 2,000 candles by default; the SDK accumulates from the first supplied bar.',
};

function buildCatalog(): readonly VendorEndpoint[] {
  const entries: VendorEndpoint[] = [];
  for (const row of ALIAS_TABLE) {
    for (const endpoint of toArray(row.taapi)) {
      const name = 'taapi:' + endpoint;
      const note = NOTES[endpoint];
      entries.push(
        Object.freeze({
          kind: 'indicator' as const,
          vendor: 'taapi' as const,
          endpoint,
          name,
          indicator: row.totalfinance,
          parameters: Object.freeze({ ...(EXTERNAL_PARAMETER_BINDINGS[name] ?? {}) }),
          parameterNames: Object.freeze({ ...(PARAMETER_NAMES[endpoint] ?? {}) }),
          evidence: VENDOR_SAMPLE.has(endpoint) ? 'vendorSample' : 'definition',
          ...(note === undefined ? {} : { note }),
        }),
      );
    }
  }
  const report = (row: ReportRow, outsideDirectory: boolean): VendorReportEndpoint => {
    const [endpoint, functionName, usage, keywords, category = 'price-action'] = row;
    return Object.freeze({
      kind: 'report' as const,
      vendor: 'taapi' as const,
      endpoint,
      name: 'taapi:' + endpoint,
      functionName,
      importPath: IMPORT_PATH,
      usage,
      keywords: Object.freeze([...keywords]),
      category,
      evidence: VENDOR_SAMPLE.has(endpoint) ? 'vendorSample' : 'definition',
      ...(outsideDirectory ? { outsideDirectory: true } : {}),
    });
  };
  for (const row of REPORTS) entries.push(report(row, false));
  for (const row of OUTSIDE_DIRECTORY) entries.push(report(row, true));
  for (const withheld of WITHHELD)
    entries.push(
      Object.freeze({ ...withheld, alternatives: Object.freeze([...withheld.alternatives]) }),
    );
  const seen = new Set<string>();
  for (const entry of entries) {
    if (seen.has(entry.name))
      throw new InputError(`vendorCatalog: "${entry.name}" is listed more than once.`, {
        code: ErrorCode.RegistryAliasConflict,
        context: { name: entry.name },
      });
    seen.add(entry.name);
  }
  return Object.freeze(entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0)));
}

/**
 * Every TAAPI endpoint in the December 1, 2026 directory, plus the documented `volumeprofile` and
 * `srl`, sorted by qualified name. Each entry says which SDK calculation answers it and how.
 */
export const VENDOR_ENDPOINTS: readonly VendorEndpoint[] = buildCatalog();

const byName = new Map(VENDOR_ENDPOINTS.map((entry) => [entry.name, entry]));

/**
 * The catalog entry for a qualified vendor name (`taapi:fvg`, case-insensitive), or `undefined`.
 * Unlike `resolveIndicator`, it also answers chart-report and withheld names, with the function
 * to call or the reason there is none.
 */
export function resolveVendorEndpoint(name: string): VendorEndpoint | undefined {
  if (typeof name !== 'string')
    throw new InputError(
      `resolveVendorEndpoint: name must be a qualified vendor name such as "taapi:fvg", got ${name === null ? 'null' : typeof name}.`,
      { code: ErrorCode.InputWrongType, context: {} },
    );
  return byName.get(name.toLowerCase());
}
