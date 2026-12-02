/**
 * Cross-library name aliases (spec §13.5 — naming/compatibility).
 *
 * TotalFinance uses camelCase canonical names. Traders coming from TA-Lib (`WILLR`), pandas-ta (`willr`)
 * or TradingView (`Williams %R`) can resolve those to the canonical indicator via
 * `resolveIndicator` / `resolveIndicatorName`. Resolution is case-insensitive and prefers an exact
 * canonical match, so `RSI`, `rsi` and `Rsi` all map to `rsi`. The same `ALIAS_TABLE` drives the
 * generated compatibility matrix (`compatibilityMatrixMarkdown`).
 *
 * Aliases are curated, not guessed: a row only lists an external name when that library genuinely
 * exposes the indicator under it. The `totalfinance` field of every row is validated against the live
 * registry at module load, so a typo or a removed indicator fails fast.
 */

import { externalNames, qualifiedTaapiNames, toArray } from './alias-names.js';
import { ErrorCode, InputError } from '@totalfinance/core';
import type { Indicator } from './framework.js';
import {
  getIndicator,
  hasIndicator,
  listIndicators,
  type RegisteredIndicator,
} from './registry.js';
import { EXTERNAL_PARAMETER_BINDINGS, recordParameterBinding } from './vendor-bindings.js';

export interface IndicatorAliasRow {
  /** Canonical TotalFinance name (must be registered). */
  totalfinance: string;
  /** TA-Lib function name(s), uppercase. */
  talib?: string | string[];
  /** pandas-ta name(s), snake_case. */
  pandas?: string | string[];
  /** TAAPI endpoint id. Resolve with the taapi: prefix to avoid cross-vendor collisions. */
  taapi?: string | string[];
  /** TradingView display name. */
  tradingview?: string;
}

/**
 * Curated TotalFinance ↔ TA-Lib ↔ pandas-ta ↔ TradingView name map. Grouped by family for readability;
 * the order is informational only (resolution and the matrix index it independently).
 */
export const ALIAS_TABLE: readonly IndicatorAliasRow[] = [
  {
    totalfinance: 'stochasticMomentumIndex',
    taapi: 'smi',
    tradingview: 'Stochastic Momentum Index',
  },
  { totalfinance: 'doubleSmoothedStochastics', taapi: 'dss' },
  { totalfinance: 'intradayMomentumIndex', taapi: 'imi' },
  { totalfinance: 'acceleratorOscillator', taapi: 'accosc' },
  { totalfinance: 'averageDailyRange', taapi: 'adr' },
  { totalfinance: 'williamsAlligator', taapi: 'williamsalligator' },
  { totalfinance: 'mcClellanOscillator', taapi: 'mcclellan' },
  { totalfinance: 'abandonedBaby', taapi: 'abandonedbaby' },
  { totalfinance: 'abs', taapi: 'abs' },
  { totalfinance: 'advanceBlock', taapi: 'advanceblock' },
  { totalfinance: 'beltHold', taapi: 'belthold' },
  { totalfinance: 'bollingerBandWidth', taapi: 'bbw' },
  { totalfinance: 'breakaway', taapi: 'breakaway' },
  { totalfinance: 'closingMarubozu', taapi: 'closingmarubozu' },
  { totalfinance: 'concealBabySwallow', taapi: 'concealbabyswall' },
  { totalfinance: 'counterattack', taapi: 'counterattack' },
  { totalfinance: 'darkCloudCover', taapi: 'darkcloudcover' },
  { totalfinance: 'degreesToRadians', taapi: 'torad' },
  { totalfinance: 'doji', taapi: 'doji' },
  { totalfinance: 'dojiStar', taapi: 'dojistar' },
  { totalfinance: 'dragonflyDoji', taapi: 'dragonflydoji' },
  { totalfinance: 'engulfing', taapi: 'engulfing' },
  { totalfinance: 'eveningDojiStar', taapi: 'eveningdojistar' },
  { totalfinance: 'eveningStar', taapi: 'eveningstar' },
  { totalfinance: 'gapSideSideWhite', taapi: 'gapsidesidewhite' },
  { totalfinance: 'gravestoneDoji', taapi: 'gravestonedoji' },
  { totalfinance: 'hammer', taapi: 'hammer' },
  { totalfinance: 'hangingMan', taapi: 'hangingman' },
  { totalfinance: 'harami', taapi: 'harami' },
  { totalfinance: 'haramiCross', taapi: 'haramicross' },
  { totalfinance: 'highWave', taapi: 'highwave' },
  { totalfinance: 'hikkake', taapi: 'hikkake' },
  { totalfinance: 'hikkakeMod', taapi: 'hikkakemod' },
  { totalfinance: 'homingPigeon', taapi: 'homingpigeon' },
  { totalfinance: 'identicalThreeCrows', taapi: 'identical3crows' },
  { totalfinance: 'inNeck', taapi: 'inneck' },
  { totalfinance: 'invertedHammer', taapi: 'invertedhammer' },
  { totalfinance: 'kicking', taapi: 'kicking' },
  { totalfinance: 'kickingByLength', taapi: 'kickingbylength' },
  { totalfinance: 'kvo', taapi: 'kvo' },
  { totalfinance: 'ladderBottom', taapi: 'ladderbottom' },
  { totalfinance: 'lag', taapi: 'lag' },
  { totalfinance: 'longLeggedDoji', taapi: 'longleggeddoji' },
  { totalfinance: 'longLine', taapi: 'longline' },
  { totalfinance: 'marubozu', taapi: 'marubozu' },
  { totalfinance: 'matHold', taapi: 'mathold' },
  { totalfinance: 'matchingLow', taapi: 'matchinglow' },
  { totalfinance: 'morningDojiStar', taapi: 'morningdojistar' },
  { totalfinance: 'morningStar', taapi: 'morningstar' },
  { totalfinance: 'onNeck', taapi: 'onneck' },
  { totalfinance: 'openingMarubozu', taapi: 'openingmarubozu' },
  { totalfinance: 'piercing', taapi: 'piercing' },
  { totalfinance: 'radiansToDegrees', taapi: 'todeg' },
  { totalfinance: 'regressionStandardError', taapi: 'stderr' },
  { totalfinance: 'rickshawMan', taapi: 'rickshawman' },
  { totalfinance: 'riseFallThreeMethods', taapi: 'risefall3methods' },
  { totalfinance: 'round', taapi: 'round' },
  { totalfinance: 'separatingLines', taapi: 'separatinglines' },
  { totalfinance: 'shootingStar', taapi: 'shootingstar' },
  { totalfinance: 'shortLine', taapi: 'shortline' },
  { totalfinance: 'spinningTop', taapi: 'spinningtop' },
  { totalfinance: 'stalledPattern', taapi: 'stalledpattern' },
  { totalfinance: 'stickSandwich', taapi: 'sticksandwich' },
  { totalfinance: 'takuri', taapi: 'takuri' },
  { totalfinance: 'tasukiGap', taapi: 'tasukigap' },
  { totalfinance: 'threeBlackCrows', taapi: '3blackcrows' },
  { totalfinance: 'threeInside', taapi: '3inside' },
  { totalfinance: 'threeLineStrike', taapi: '3linestrike' },
  { totalfinance: 'threeOutside', taapi: '3outside' },
  { totalfinance: 'threeStarsInSouth', taapi: '3starsinsouth' },
  { totalfinance: 'threeWhiteSoldiers', taapi: '3whitesoldiers' },
  { totalfinance: 'thrusting', taapi: 'thrusting' },
  { totalfinance: 'triStar', taapi: 'tristar' },
  { totalfinance: 'trunc', taapi: 'trunc' },
  { totalfinance: 'twoCrows', taapi: '2crows' },
  { totalfinance: 'uniqueThreeRiver', taapi: 'unique3river' },
  { totalfinance: 'upsideGapTwoCrows', taapi: 'upsidegap2crows' },
  { totalfinance: 'xSideGapThreeMethods', taapi: 'xsidegap3methods' },
  // ── transforms / price ──────────────────────────────────────────────────
  {
    totalfinance: 'typicalPrice',
    taapi: 'typprice',
    talib: 'TYPPRICE',
    pandas: ['hlc3', 'typprice'],
    tradingview: 'Typical Price',
  },
  {
    totalfinance: 'medianPrice',
    taapi: 'medprice',
    talib: 'MEDPRICE',
    pandas: ['hl2', 'medprice'],
    tradingview: 'Median Price',
  },
  {
    totalfinance: 'averagePrice',
    taapi: 'avgprice',
    talib: 'AVGPRICE',
    pandas: ['avgprice', 'ohlc4'],
    tradingview: 'Average Price',
  },
  {
    totalfinance: 'weightedClose',
    taapi: 'wclprice',
    talib: 'WCLPRICE',
    pandas: 'wcp',
    tradingview: 'Weighted Close',
  },
  { totalfinance: 'trueRange', taapi: 'trange', talib: 'TRANGE', pandas: 'true_range' },
  {
    totalfinance: 'heikinAshi',
    taapi: 'heikinashicandles',
    pandas: 'ha',
    tradingview: 'Heikin Ashi',
  },
  { totalfinance: 'returns', pandas: 'percent_return' },
  { totalfinance: 'logReturns', pandas: 'log_return' },
  { totalfinance: 'drawdown', pandas: 'drawdown' },

  // ── moving averages ─────────────────────────────────────────────────────
  { totalfinance: 'sma', taapi: 'sma', talib: 'SMA', pandas: 'sma', tradingview: 'SMA' },
  { totalfinance: 'ema', taapi: 'ema', talib: 'EMA', pandas: 'ema', tradingview: 'EMA' },
  { totalfinance: 'wma', taapi: 'wma', talib: 'WMA', pandas: 'wma', tradingview: 'WMA' },
  { totalfinance: 'rma', taapi: ['smma', 'wilders'], pandas: 'rma', tradingview: 'RMA' },
  { totalfinance: 'dema', taapi: 'dema', talib: 'DEMA', pandas: 'dema' },
  { totalfinance: 'tema', taapi: 'tema', talib: 'TEMA', pandas: 'tema' },
  { totalfinance: 'trima', taapi: 'trima', talib: 'TRIMA', pandas: 'trima' },
  { totalfinance: 't3', taapi: 't3', talib: 'T3', pandas: 't3' },
  { totalfinance: 'kama', taapi: 'kama', talib: 'KAMA', pandas: 'kama' },
  { totalfinance: 'mama', taapi: 'mama', talib: 'MAMA', pandas: 'mama' },
  { totalfinance: 'hma', taapi: 'hma', pandas: 'hma', tradingview: 'HMA' },
  { totalfinance: 'zlema', taapi: 'zlema', pandas: 'zlma', tradingview: 'ZLEMA' },
  { totalfinance: 'alma', pandas: 'alma', tradingview: 'ALMA' },
  // `taapi:vidya` is withheld: TAAPI weights by a short/long standard-deviation ratio, this study by CMO.
  { totalfinance: 'vidya', pandas: 'vidya', tradingview: 'VIDYA' },
  { totalfinance: 'mcginley', pandas: 'mcgd', tradingview: 'McGinley Dynamic' },
  { totalfinance: 'superSmoother', pandas: 'ssf' },
  { totalfinance: 'vwma', taapi: 'vwma', pandas: 'vwma', tradingview: 'VWMA' },
  { totalfinance: 'movingAverage', taapi: 'ma', talib: 'MA', pandas: 'ma' },
  { totalfinance: 'midpoint', taapi: 'midpoint', talib: 'MIDPOINT', pandas: 'midpoint' },
  { totalfinance: 'midprice', taapi: 'midprice', talib: 'MIDPRICE', pandas: 'midprice' },
  { totalfinance: 'fwma', pandas: 'fwma' },
  { totalfinance: 'sineWma', pandas: 'sinwma' },
  { totalfinance: 'pascalWma', pandas: 'pwma' },
  { totalfinance: 'symmetricWma', pandas: 'swma' },
  { totalfinance: 'jma', pandas: 'jma' },
  { totalfinance: 'holtWinterMovingAverage', pandas: 'hwma' },
  { totalfinance: 'rainbowMovingAverage', pandas: 'rainbow' },
  { totalfinance: 'movingAverageRibbon', pandas: 'mmar' },
  {
    totalfinance: 'gannHighLowActivator',
    taapi: 'hiloact',
    pandas: 'hilo',
    tradingview: 'Gann HiLo Activator',
  },

  // ── momentum / oscillators ──────────────────────────────────────────────
  { totalfinance: 'rsi', taapi: 'rsi', talib: 'RSI', pandas: 'rsi', tradingview: 'RSI' },
  { totalfinance: 'macd', taapi: 'macd', talib: 'MACD', pandas: 'macd', tradingview: 'MACD' },
  { totalfinance: 'macdExt', taapi: 'macdext', talib: 'MACDEXT', pandas: 'macdext' },
  { totalfinance: 'macdFix', talib: 'MACDFIX', pandas: 'macdfix' },
  { totalfinance: 'roc', taapi: 'roc', talib: 'ROC', pandas: 'roc' },
  { totalfinance: 'rocp', taapi: 'rocp', talib: 'ROCP', pandas: 'rocp' },
  { totalfinance: 'rocr', taapi: 'rocr', talib: 'ROCR', pandas: 'rocr' },
  { totalfinance: 'rocr100', taapi: 'rocr100', talib: 'ROCR100', pandas: 'rocr100' },
  { totalfinance: 'momentum', taapi: 'mom', talib: 'MOM', pandas: 'mom' },
  { totalfinance: 'cmo', taapi: 'cmo', talib: 'CMO', pandas: 'cmo' },
  { totalfinance: 'apo', taapi: 'apo', talib: 'APO', pandas: 'apo' },
  { totalfinance: 'ppo', taapi: 'ppo', talib: 'PPO', pandas: 'ppo' },
  {
    totalfinance: 'stochRsi',
    taapi: 'stochrsi',
    talib: 'STOCHRSI',
    pandas: 'stochrsi',
    tradingview: 'Stochastic RSI',
  },
  { totalfinance: 'trix', taapi: 'trix', talib: 'TRIX', pandas: 'trix' },
  { totalfinance: 'dpo', taapi: 'dpo', pandas: 'dpo' },
  { totalfinance: 'tsi', taapi: 'tsi', pandas: 'tsi', tradingview: 'TSI' },
  { totalfinance: 'kst', pandas: 'kst', tradingview: 'KST' },
  { totalfinance: 'cci', taapi: 'cci', talib: 'CCI', pandas: 'cci', tradingview: 'CCI' },
  {
    totalfinance: 'williamsR',
    taapi: 'willr',
    talib: 'WILLR',
    pandas: 'willr',
    tradingview: 'Williams %R',
  },
  {
    totalfinance: 'awesomeOscillator',
    taapi: 'ao',
    pandas: 'ao',
    tradingview: 'Awesome Oscillator',
  },
  { totalfinance: 'ultimateOscillator', taapi: 'ultosc', talib: 'ULTOSC', pandas: 'uo' },
  {
    totalfinance: 'fisherTransform',
    taapi: 'fisher',
    pandas: 'fisher',
    tradingview: 'Fisher Transform',
  },
  {
    totalfinance: 'stochastic',
    taapi: 'stoch',
    talib: 'STOCH',
    pandas: 'stoch',
    tradingview: 'Stochastic',
  },
  { totalfinance: 'stochFast', taapi: 'stochf', talib: 'STOCHF', pandas: 'stochf' },
  { totalfinance: 'bop', taapi: 'bop', talib: 'BOP', pandas: 'bop' },
  { totalfinance: 'bias', pandas: 'bias' },
  { totalfinance: 'cfo', pandas: 'cfo' },
  { totalfinance: 'forecastOscillator', taapi: 'fosc', pandas: 'fosc' },
  { totalfinance: 'cti', pandas: 'cti' },
  {
    totalfinance: 'coppock',
    taapi: 'coppockcurve',
    pandas: 'coppock',
    tradingview: 'Coppock Curve',
  },
  { totalfinance: 'efficiencyRatio', pandas: 'er' },
  { totalfinance: 'centerOfGravity', pandas: 'cg' },
  { totalfinance: 'psychologicalLine', pandas: 'psl' },
  { totalfinance: 'slope', pandas: 'slope' },
  { totalfinance: 'pvo', pandas: 'pvo' },
  { totalfinance: 'elderRay', pandas: 'eri', tradingview: 'Elder Ray' },
  { totalfinance: 'brar', pandas: 'brar' },
  { totalfinance: 'kdj', taapi: 'kdj', pandas: 'kdj', tradingview: 'KDJ' },
  { totalfinance: 'relativeVigorIndex', taapi: 'rvgi', pandas: 'rvgi', tradingview: 'RVGI' },
  { totalfinance: 'pgo', pandas: 'pgo' },
  { totalfinance: 'inertia', pandas: 'inertia' },
  { totalfinance: 'laguerreRsi', pandas: 'lrsi' },
  { totalfinance: 'qqe', pandas: 'qqe', tradingview: 'QQE' },
  { totalfinance: 'rsx', pandas: 'rsx' },
  {
    totalfinance: 'schaffTrendCycle',
    taapi: 'stc',
    pandas: 'stc',
    tradingview: 'Schaff Trend Cycle',
  },
  { totalfinance: 'squeeze', taapi: 'squeeze', pandas: 'squeeze', tradingview: 'TTM Squeeze' },
  { totalfinance: 'squeezePro', pandas: 'squeeze_pro' },
  { totalfinance: 'projectionOscillator', pandas: 'po' },
  { totalfinance: 'smcSweep', pandas: 'smc_sweep' },
  {
    totalfinance: 'tdSequential',
    taapi: 'tdsequential',
    pandas: 'td_seq',
    tradingview: 'TD Sequential',
  },
  { totalfinance: 'trixHistogram', pandas: 'trixh' },
  { totalfinance: 'smiErgodic', pandas: 'smi', tradingview: 'SMI Ergodic' },
  { totalfinance: 'volumeWeightedMacd', pandas: 'vwmacd' },

  // ── trend ───────────────────────────────────────────────────────────────
  { totalfinance: 'adx', taapi: ['adx', 'dmi'], talib: 'ADX', pandas: 'adx', tradingview: 'ADX' },
  { totalfinance: 'adxr', taapi: 'adxr', talib: 'ADXR', pandas: 'adxr' },
  { totalfinance: 'dmi', taapi: ['di', 'dm'], pandas: 'dm' },
  { totalfinance: 'dx', taapi: 'dx', talib: 'DX', pandas: 'dx' },
  { totalfinance: 'plusDI', taapi: 'plus_di', talib: 'PLUS_DI' },
  { totalfinance: 'minusDI', taapi: 'minus_di', talib: 'MINUS_DI' },
  { totalfinance: 'plusDM', taapi: 'plus_dm', talib: 'PLUS_DM', pandas: 'plus_dm' },
  { totalfinance: 'minusDM', taapi: 'minus_dm', talib: 'MINUS_DM', pandas: 'minus_dm' },
  { totalfinance: 'aroon', taapi: 'aroon', talib: 'AROON', pandas: 'aroon', tradingview: 'Aroon' },
  { totalfinance: 'aroonOscillator', taapi: 'aroonosc', talib: 'AROONOSC', pandas: 'aroonosc' },
  {
    totalfinance: 'psar',
    taapi: ['psar', 'sar'],
    talib: 'SAR',
    pandas: 'psar',
    tradingview: 'Parabolic SAR',
  },
  { totalfinance: 'psarExt', taapi: 'sarext', talib: 'SAREXT', pandas: 'sarext' },
  {
    totalfinance: 'supertrend',
    taapi: 'supertrend',
    pandas: 'supertrend',
    tradingview: 'Supertrend',
  },
  {
    totalfinance: 'ichimoku',
    taapi: 'ichimoku',
    pandas: 'ichimoku',
    tradingview: 'Ichimoku Cloud',
  },
  { totalfinance: 'vortex', taapi: 'vortex', pandas: 'vortex', tradingview: 'Vortex' },
  { totalfinance: 'linreg', taapi: ['linearreg', 'linreg'], talib: 'LINEARREG', pandas: 'linreg' },
  {
    totalfinance: 'linregSlope',
    taapi: ['linearreg_slope', 'linregslope'],
    talib: 'LINEARREG_SLOPE',
    pandas: 'linregslope',
  },
  {
    totalfinance: 'linregIntercept',
    taapi: ['linearreg_intercept', 'linregintercept'],
    talib: 'LINEARREG_INTERCEPT',
    pandas: 'linregintercept',
  },
  {
    totalfinance: 'linregAngle',
    taapi: 'linearreg_angle',
    talib: 'LINEARREG_ANGLE',
    pandas: 'linregangle',
  },
  { totalfinance: 'tsf', taapi: 'tsf', talib: 'TSF', pandas: 'tsf' },
  { totalfinance: 'chandelierExit', pandas: 'ce', tradingview: 'Chandelier Exit' },
  {
    totalfinance: 'choppinessIndex',
    taapi: 'chop',
    pandas: 'chop',
    tradingview: 'Choppiness Index',
  },
  { totalfinance: 'chandeKrollStop', pandas: 'cksp', tradingview: 'Chande Kroll Stop' },
  {
    totalfinance: 'centralPivotRange',
    pandas: ['cpr', 'cpr_option'],
    tradingview: 'Central Pivot Range',
  },
  { totalfinance: 'amat', pandas: 'amat' },
  { totalfinance: 'linearDecay', taapi: 'decay', pandas: ['decay', 'linear_decay'] },
  { totalfinance: 'exponentialDecay', taapi: 'edecay', pandas: 'edecay' },
  { totalfinance: 'increasing', pandas: 'increasing' },
  { totalfinance: 'decreasing', pandas: 'decreasing' },
  { totalfinance: 'longRun', pandas: 'long_run' },
  { totalfinance: 'shortRun', pandas: 'short_run' },
  { totalfinance: 'pMax', pandas: 'pmax', tradingview: 'PMax' },
  { totalfinance: 'qstick', taapi: 'qstick', pandas: 'qstick' },
  { totalfinance: 'ttmTrend', pandas: 'ttm_trend', tradingview: 'TTM Trend' },
  { totalfinance: 'verticalHorizontalFilter', taapi: 'vhf', pandas: 'vhf' },
  { totalfinance: 'trendSignals', pandas: 'tsignals' },
  { totalfinance: 'crossSignals', pandas: 'xsignals' },

  // ── volatility / channels ───────────────────────────────────────────────
  { totalfinance: 'atr', taapi: 'atr', talib: 'ATR', pandas: 'atr', tradingview: 'ATR' },
  { totalfinance: 'natr', taapi: 'natr', talib: 'NATR', pandas: 'natr' },
  {
    totalfinance: 'bbands',
    taapi: 'bbands',
    talib: 'BBANDS',
    pandas: 'bbands',
    tradingview: 'Bollinger Bands',
  },
  {
    totalfinance: 'keltner',
    taapi: 'keltnerchannels',
    pandas: 'kc',
    tradingview: 'Keltner Channels',
  },
  {
    totalfinance: 'donchian',
    taapi: 'donchianchannels',
    pandas: 'donchian',
    tradingview: 'Donchian Channels',
  },
  { totalfinance: 'standardDeviation', taapi: 'stddev', talib: 'STDDEV', pandas: 'stdev' },
  { totalfinance: 'variance', taapi: 'var', talib: 'VAR', pandas: 'variance' },
  {
    totalfinance: 'relativeVolatilityIndex',
    pandas: 'rvi',
    tradingview: 'Relative Volatility Index',
  },
  { totalfinance: 'aberration', pandas: 'aberration' },
  {
    totalfinance: 'accelerationBands',
    taapi: 'accbands',
    pandas: 'accbands',
    tradingview: 'Acceleration Bands',
  },
  { totalfinance: 'historicalVolatility', taapi: 'volatility', pandas: ['hvol', 'avolume'] },
  { totalfinance: 'chaikinVolatility', taapi: 'cvi', pandas: 'cvi' },
  { totalfinance: 'holtWinterChannel', pandas: 'hwc' },
  { totalfinance: 'massIndex', taapi: 'mass', pandas: 'massi', tradingview: 'Mass Index' },
  { totalfinance: 'priceDistance', pandas: 'pdist' },
  { totalfinance: 'elderThermometer', pandas: 'thermo' },
  { totalfinance: 'ulcerIndex', pandas: 'ui', tradingview: 'Ulcer Index' },

  // ── volume ──────────────────────────────────────────────────────────────
  { totalfinance: 'obv', taapi: 'obv', talib: 'OBV', pandas: 'obv', tradingview: 'OBV' },
  { totalfinance: 'vwap', taapi: 'vwap', pandas: 'vwap', tradingview: 'VWAP' },
  {
    totalfinance: 'adLine',
    taapi: 'ad',
    talib: 'AD',
    pandas: 'ad',
    tradingview: 'Accumulation/Distribution',
  },
  { totalfinance: 'chaikinOscillator', taapi: 'adosc', talib: 'ADOSC', pandas: 'adosc' },
  { totalfinance: 'chaikinMoneyFlow', taapi: 'cmf', pandas: 'cmf', tradingview: 'CMF' },
  {
    totalfinance: 'mfi',
    taapi: 'mfi',
    talib: 'MFI',
    pandas: 'mfi',
    tradingview: 'Money Flow Index',
  },
  { totalfinance: 'pvt', pandas: 'pvt', tradingview: 'Price Volume Trend' },
  { totalfinance: 'easeOfMovement', taapi: 'eom', pandas: 'eom', tradingview: 'Ease of Movement' },
  { totalfinance: 'forceIndex', pandas: 'efi', tradingview: 'Force Index' },
  { totalfinance: 'nvi', taapi: 'nvi', pandas: 'nvi' },
  { totalfinance: 'pvi', taapi: 'pvi', pandas: 'pvi' },
  { totalfinance: 'klinger', pandas: 'kvo', tradingview: 'Klinger Oscillator' },
  { totalfinance: 'archerObv', pandas: 'aobv' },
  {
    totalfinance: 'marketFacilitationIndex',
    taapi: 'marketfi',
    pandas: 'marketfi',
    tradingview: 'Market Facilitation Index',
  },
  { totalfinance: 'priceVolume', pandas: 'pvol' },
  { totalfinance: 'priceVolumeRank', pandas: 'pvr' },
  {
    totalfinance: 'volumeOscillator',
    taapi: 'vosc',
    pandas: 'vosc',
    tradingview: 'Volume Oscillator',
  },
  { totalfinance: 'williamsAd', taapi: 'wad', pandas: 'wad', tradingview: 'Williams A/D' },

  // ── cycle (Hilbert transform) ───────────────────────────────────────────
  { totalfinance: 'dsp', pandas: 'dsp' },
  { totalfinance: 'ebsw', pandas: 'ebsw' },
  { totalfinance: 'msw', taapi: 'msw', pandas: 'msw' },
  { totalfinance: 'htDcPeriod', taapi: 'ht_dcperiod', talib: 'HT_DCPERIOD', pandas: 'ht_dcperiod' },
  { totalfinance: 'htDcPhase', taapi: 'ht_dcphase', talib: 'HT_DCPHASE', pandas: 'ht_dcphase' },
  { totalfinance: 'htPhasor', taapi: 'ht_phasor', talib: 'HT_PHASOR', pandas: 'ht_phasor' },
  { totalfinance: 'htSine', taapi: 'ht_sine', talib: 'HT_SINE', pandas: 'ht_sine' },
  {
    totalfinance: 'htTrendMode',
    taapi: 'ht_trendmode',
    talib: 'HT_TRENDMODE',
    pandas: 'ht_trendmode',
  },
  {
    totalfinance: 'htTrendline',
    taapi: 'ht_trendline',
    talib: 'HT_TRENDLINE',
    pandas: 'ht_trendline',
  },

  // ── price action (smart money concepts) ─────────────────────────────────
  { totalfinance: 'fairValueGaps', tradingview: 'Fair Value Gap' },
  { totalfinance: 'orderBlocks', tradingview: 'Order Block' },
  { totalfinance: 'liquiditySweeps', tradingview: 'Liquidity Sweep' },
  { totalfinance: 'equalHighs', tradingview: 'Equal Highs' },
  { totalfinance: 'equalLows', tradingview: 'Equal Lows' },
  { totalfinance: 'atrTrailingStop', tradingview: 'ATR Trailing Stop' },
  { totalfinance: 'swingTrailingStop', tradingview: 'Swing Trailing Stop' },

  // ── candlestick wrappers ────────────────────────────────────────────────
  { totalfinance: 'cdlDoji', pandas: 'cdl_doji' },
  { totalfinance: 'cdlInside', pandas: 'cdl_inside' },
  { totalfinance: 'cdlZ', pandas: 'cdl_z' },

  // ── statistics / operators ──────────────────────────────────────────────
  { totalfinance: 'beta', taapi: 'beta', talib: 'BETA', pandas: 'beta' },
  { totalfinance: 'correl', taapi: 'correl', talib: 'CORREL', pandas: 'correl' },
  { totalfinance: 'rollingMin', taapi: 'min', talib: 'MIN', pandas: 'rolling_min' },
  { totalfinance: 'rollingMax', taapi: 'max', talib: 'MAX', pandas: 'rolling_max' },
  { totalfinance: 'rollingSum', taapi: 'sum', talib: 'SUM', pandas: 'rolling_sum' },
  { totalfinance: 'rollingMinIndex', taapi: 'minindex', talib: 'MININDEX' },
  { totalfinance: 'rollingMaxIndex', taapi: 'maxindex', talib: 'MAXINDEX' },
  { totalfinance: 'rollingMinMax', taapi: 'minmax', talib: 'MINMAX' },
  { totalfinance: 'rollingMinMaxIndex', taapi: 'minmaxindex', talib: 'MINMAXINDEX' },
  { totalfinance: 'mad', taapi: ['avgdev', 'md'], pandas: ['mad', 'md'] },
  { totalfinance: 'rollingMedian', pandas: 'median' },
  { totalfinance: 'rollingQuantile', pandas: 'quantile' },
  { totalfinance: 'skew', pandas: 'skew' },
  { totalfinance: 'kurtosis', pandas: 'kurtosis' },
  { totalfinance: 'entropy', pandas: 'entropy' },
  // pandas-ta exposes no standard-error function (only `stdev` / `tos_stdevall`), and the curation
  // rule is that a row lists an external name only when that library genuinely has it — the previous
  // `pandas: 'standardError'` was TotalFinance's own camelCase name echoed back, which pandas-ta would
  // never accept.
  { totalfinance: 'standardError' },
  { totalfinance: 'zScore', pandas: 'zscore' },
  { totalfinance: 'tosStdevAll', pandas: 'tos_stdevall' },
  { totalfinance: 'acos', taapi: 'acos', talib: 'ACOS', pandas: 'acos' },
  { totalfinance: 'asin', taapi: 'asin', talib: 'ASIN', pandas: 'asin' },
  { totalfinance: 'atan', taapi: 'atan', talib: 'ATAN', pandas: 'atan' },
  { totalfinance: 'ceil', taapi: 'ceil', talib: 'CEIL', pandas: 'ceil' },
  { totalfinance: 'cos', taapi: 'cos', talib: 'COS', pandas: 'cos' },
  { totalfinance: 'cosh', taapi: 'cosh', talib: 'COSH', pandas: 'cosh' },
  { totalfinance: 'exp', taapi: 'exp', talib: 'EXP', pandas: 'exp' },
  { totalfinance: 'floor', taapi: 'floor', talib: 'FLOOR', pandas: 'floor' },
  { totalfinance: 'ln', taapi: 'ln', talib: 'LN', pandas: 'ln' },
  { totalfinance: 'log10', taapi: 'log10', talib: 'LOG10', pandas: 'log10' },
  { totalfinance: 'sin', taapi: 'sin', talib: 'SIN', pandas: 'sin' },
  { totalfinance: 'sinh', taapi: 'sinh', talib: 'SINH', pandas: 'sinh' },
  { totalfinance: 'sqrt', taapi: 'sqrt', talib: 'SQRT', pandas: 'sqrt' },
  { totalfinance: 'tan', taapi: 'tan', talib: 'TAN', pandas: 'tan' },
  { totalfinance: 'tanh', taapi: 'tanh', talib: 'TANH', pandas: 'tanh' },
  { totalfinance: 'add', taapi: 'add', talib: 'ADD', pandas: 'add' },
  { totalfinance: 'sub', taapi: 'sub', talib: 'SUB', pandas: 'sub' },
  { totalfinance: 'mult', taapi: ['mul', 'mult'], talib: 'MULT', pandas: 'mult' },
  { totalfinance: 'div', taapi: 'div', talib: 'DIV', pandas: 'div' },
  { totalfinance: 'crossover', pandas: 'crossover' },
  { totalfinance: 'crossany', pandas: 'crossany' },
  { totalfinance: 'barSince', tradingview: 'BarsSince' },
  { totalfinance: 'valueWhen', tradingview: 'ValueWhen' },
  { totalfinance: 'highestBars', tradingview: 'HighestBars' },
  { totalfinance: 'lowestBars', tradingview: 'LowestBars' },
];

// ── build the resolution indices (validated at module load) ────────────────

/** Lowercased canonical name → canonical name (case-insensitive canonical lookup). */
const lowerCanonical = new Map<string, string>();
for (const e of listIndicators()) {
  lowerCanonical.set(e.name.toLowerCase(), e.name);
}

/** Lowercased external alias → canonical name. */
const aliasIndex = new Map<string, string>();
const seenCanonical = new Set<string>();
for (const row of ALIAS_TABLE) {
  if (!hasIndicator(row.totalfinance)) {
    throw new InputError(
      `aliasTable: Alias table references unregistered indicator "${row.totalfinance}".`,
      {
        code: ErrorCode.RegistryUnknownAliasTarget,
        context: { name: row.totalfinance },
      },
    );
  }
  if (seenCanonical.has(row.totalfinance)) {
    throw new InputError(`aliasTable: Duplicate alias row for "${row.totalfinance}".`, {
      code: ErrorCode.RegistryDuplicateAliasRow,
      context: { name: row.totalfinance },
    });
  }
  seenCanonical.add(row.totalfinance);
  for (const name of externalNames(row)) {
    const key = name.toLowerCase();
    const existing = aliasIndex.get(key);
    if (existing && existing !== row.totalfinance) {
      throw new InputError(
        `aliasTable: Alias "${name}" is claimed by both "${existing}" and "${row.totalfinance}".`,
        { code: ErrorCode.RegistryAliasConflict, context: { alias: name } },
      );
    }
    aliasIndex.set(key, row.totalfinance);
  }
}

// ── external names that bind parameters ───────────────────────────────────

/**
 * A facade that runs `indicator` with `binding` merged under the caller's parameters. The batch
 * call, `.explain()` and `.stream()` (so `.peek()` too) all merge; `.fromJSON` restores the
 * underlying indicator, because a snapshot already records the parameters it ran with. A
 * non-object `parameters` passes through unmerged, so the positional-call teaching error survives.
 */
function bindParameters<Params, In, Out>(
  indicator: Indicator<Params, In, Out>,
  binding: Readonly<Record<string, unknown>>,
): Indicator<Params, In, Out> {
  // An explicitly undefined field is an omission, as everywhere else: it keeps the bound value.
  const merge = (parameters?: Params): Params =>
    parameters === undefined
      ? ({ ...binding } as Params)
      : parameters !== null && typeof parameters === 'object' && !Array.isArray(parameters)
        ? ({
            ...binding,
            ...Object.fromEntries(
              Object.entries(parameters as Record<string, unknown>).filter(
                ([, value]) => value !== undefined,
              ),
            ),
          } as Params)
        : parameters;
  const bound = ((input: ArrayLike<In>, parameters?: Params): Out[] =>
    indicator(input, merge(parameters))) as Indicator<Params, In, Out>;
  bound.explain = (input, parameters) => indicator.explain(input, merge(parameters));
  bound.stream = (parameters) => indicator.stream(merge(parameters));
  bound.fromJSON = (snapshot) => indicator.fromJSON(snapshot);
  return bound;
}

/** Bound registry views by lowercase external name, built once so repeated resolution is stable. */
const boundEntries = new Map<string, Readonly<RegisteredIndicator>>();
for (const [name, binding] of Object.entries(EXTERNAL_PARAMETER_BINDINGS)) {
  const canonical = aliasIndex.get(name);
  const entry = canonical === undefined ? undefined : getIndicator(canonical);
  if (entry === undefined || lowerCanonical.has(name)) {
    throw new InputError(
      `aliasTable: Parameter binding "${name}" must name an external alias, not a canonical or unknown name.`,
      { code: ErrorCode.RegistryUnknownAliasTarget, context: { name } },
    );
  }
  for (const key of Object.keys(binding)) {
    if (!entry.parameters.includes(key)) {
      throw new InputError(
        `aliasTable: Parameter binding "${name}" sets "${key}", which ${entry.name} does not declare.`,
        { code: ErrorCode.RegistryUnknownAliasTarget, context: { name, parameter: key } },
      );
    }
  }
  const bound: Readonly<RegisteredIndicator> = Object.freeze({
    ...entry,
    defaults: Object.freeze({ ...(entry.defaults ?? {}), ...binding }),
    indicator: bindParameters(entry.indicator, binding),
  });
  boundEntries.set(name, bound);
  recordParameterBinding(bound, binding);
}

/**
 * Resolve any TotalFinance / TA-Lib / pandas-ta / TradingView name (case-insensitive) to the canonical
 * TotalFinance indicator name. An exact canonical name wins over a case variant, which wins over an
 * external alias. Returns `undefined` if nothing matches.
 */
export function resolveIndicatorName(name: string): string | undefined {
  if (typeof name !== 'string') {
    throw new InputError(
      `resolveIndicatorName: name must be an indicator name string, got ${name === null ? 'null' : typeof name}.`,
      {
        code: ErrorCode.InputWrongType,
        context: {},
      },
    );
  }
  if (hasIndicator(name)) return name;
  const lc = name.toLowerCase();
  return lowerCanonical.get(lc) ?? aliasIndex.get(lc);
}

/**
 * Resolve a name (any convention) to its registered indicator, or `undefined`. An external name that
 * needs different defaults or units to compute its library's quantity (`taapi:bbw`, `taapi:stoch`,
 * `MININDEX`) returns that indicator with those parameters bound: the batch call, `.explain()`,
 * `.stream()` and the entry's `defaults` all use them, and caller parameters still win.
 */
export function resolveIndicator(name: string): RegisteredIndicator | undefined {
  if (typeof name !== 'string') {
    throw new InputError(
      `resolveIndicator: name must be an indicator name string, got ${name === null ? 'null' : typeof name}.`,
      {
        code: ErrorCode.InputWrongType,
        context: {},
      },
    );
  }
  const canonical = resolveIndicatorName(name);
  if (canonical === undefined) return undefined;
  const key = name.toLowerCase();
  // A canonical name or its case variant always means the SDK's own defaults.
  const bound = hasIndicator(name) || lowerCanonical.has(key) ? undefined : boundEntries.get(key);
  return bound ?? getIndicator(canonical);
}

/** The alias row for a canonical TotalFinance name, if one exists. */
export function aliasesOf(canonical: string): IndicatorAliasRow | undefined {
  return ALIAS_TABLE.find((r) => r.totalfinance === canonical);
}

// ── compatibility matrix documentation ─────────────────────────────────────

const CATEGORY_ORDER = [
  'transform',
  'moving-average',
  'momentum',
  'trend',
  'volatility',
  'volume',
  'cycle',
  'math',
  'performance',
  'statistic',
  'candlestick',
  'price-action',
  'custom',
] as const;

/** Render the canonical and vendor names as a Markdown matrix grouped by indicator category. */
export function compatibilityMatrixMarkdown(): string {
  const cell = (x?: string | string[]): string => {
    const arr = toArray(x);
    return arr.length ? arr.map((n) => `\`${n}\``).join(', ') : '—';
  };
  const byCategory = new Map<string, IndicatorAliasRow[]>();
  for (const row of ALIAS_TABLE) {
    const cat = getIndicator(row.totalfinance)?.category ?? 'custom';
    (byCategory.get(cat) ?? byCategory.set(cat, []).get(cat)!).push(row);
  }
  const lines: string[] = ['# TotalFinance indicator compatibility matrix', ''];
  lines.push(
    `TotalFinance names and aliases from TA-Lib, pandas-ta, TradingView and TAAPI. ` +
      `Any name below resolves via \`resolveIndicator\` (case-insensitive). ` +
      `${ALIAS_TABLE.length} of ${listIndicators().length} registered indicators are mapped.`,
    '',
  );
  for (const cat of CATEGORY_ORDER) {
    const rows = byCategory.get(cat);
    if (!rows || rows.length === 0) continue;
    rows.sort((a, b) => a.totalfinance.localeCompare(b.totalfinance));
    lines.push(`## ${cat} (${rows.length})`, '');
    lines.push(
      '| TotalFinance | TA-Lib | pandas-ta | TradingView | TAAPI (qualified) |',
      '| --- | --- | --- | --- | --- |',
    );
    for (const r of rows) {
      lines.push(
        `| \`${r.totalfinance}\` | ${cell(r.talib)} | ${cell(r.pandas)} | ${r.tradingview ? r.tradingview : '—'} | ${cell(qualifiedTaapiNames(r))} |`,
      );
    }
    lines.push('');
  }
  return lines.join('\n');
}
