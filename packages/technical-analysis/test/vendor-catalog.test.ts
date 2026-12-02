import { describe, expect, it } from 'vitest';
import { InputError } from '@totalfinance/core';
import * as ta from '@totalfinance/technical-analysis';

const closes = Array.from({ length: 80 }, (_, i) => 100 + Math.sin(i / 4) * 6 + i * 0.2);
const bars = closes.map((close, i) => ({
  open: closes[i - 1] ?? close,
  high: close + 1 + (i % 3) * 0.4,
  low: close - 1 - (i % 2) * 0.3,
  close,
  volume: 1000 + ((i * 37) % 11) * 50,
}));
const indicator = (name: string) => ta.resolveIndicator(name)!.indicator;
const sma = (xs: readonly number[], n: number, i: number) =>
  xs.slice(i - n + 1, i + 1).reduce((a, b) => a + b, 0) / n;

describe('qualified vendor names compute the vendor quantity', () => {
  it('binds TAAPI slow stochastic defaults, distinct from the fast stochastic', () => {
    const slow = indicator('taapi:stoch')(bars);
    expect(slow).toEqual(ta.stochastic(bars, { kPeriod: 14, dPeriod: 3, smoothK: 3 }));
    expect(indicator('taapi:stochf')(bars)).toEqual(
      ta.stochastic(bars, { kPeriod: 5, dPeriod: 3, smoothK: 1 }),
    );
    expect(slow).not.toEqual(indicator('taapi:stochf')(bars));
    // The bare pandas/TA-Lib spelling keeps the SDK's documented fast default.
    expect(indicator('stoch')(bars)).toEqual(ta.stochastic(bars));
  });

  it('keeps identity for names that need no binding, and lets caller parameters win', () => {
    expect(indicator('taapi:stderr')).toBe(ta.regressionStandardError);
    expect(indicator('taapi:stoch')(bars, { smoothK: 1 })).toEqual(
      ta.stochastic(bars, { kPeriod: 14, dPeriod: 3, smoothK: 1 }),
    );
  });

  it('binds the stream, peek, snapshot and explain paths too', () => {
    const study = ta.resolveIndicator('taapi:stoch')!.indicator;
    const batch = study(bars);
    const live = study.stream();
    bars.slice(0, 40).forEach((bar) => live.next(bar));
    const resumed = study.fromJSON(JSON.parse(JSON.stringify(live.toJSON())));
    expect(resumed.peek(bars[40]!)).toEqual(batch[40]);
    expect(resumed.next(bars[40]!)).toEqual(batch[40]);
    expect(study.explain(bars).assumptions.parameters).toMatchObject({
      kPeriod: 14,
      dPeriod: 3,
      smoothK: 3,
    });
    expect(() => study(bars, 14 as never)).toThrow(InputError);
  });

  it('reports TAAPI Bollinger BandWidth in percent', () => {
    expect(indicator('taapi:bbw')([9, 11], { period: 2, standardDeviation: 1 }).at(-1)).toBe(20);
    expect(ta.bollingerBandWidth([9, 11], { period: 2, standardDeviation: 1 }).at(-1)).toBe(0.2);
    const live = ta.bollingerBandWidth.stream({ period: 2, standardDeviation: 1, unit: 'percent' });
    live.next(9);
    const resumed = ta.bollingerBandWidth.fromJSON(JSON.parse(JSON.stringify(live.toJSON())));
    expect(resumed.next(11)).toBe(20);
  });

  it('reports extreme positions where TA-Lib and TAAPI do', () => {
    expect(ta.rollingMinIndex([9, 11], { period: 2 }).at(-1)).toBe(1);
    expect(ta.rollingMinIndex([9, 11], { period: 2, indexBasis: 'position' }).at(-1)).toBe(0);
    expect(ta.rollingMaxIndex([9, 11], { period: 2, indexBasis: 'position' }).at(-1)).toBe(1);
    expect(indicator('taapi:minmaxindex')([9, 11], { period: 2 }).at(-1)).toEqual({
      minIndex: 0,
      maxIndex: 1,
    });
    expect(indicator('MININDEX')([9, 11, 10], { period: 2 })).toEqual([NaN, 0, 2]);
    // A resumed stream keeps counting positions from its first input.
    const live = ta.rollingMaxIndex.stream({ period: 2, indexBasis: 'position' });
    [3, 1, 4].forEach((x) => live.next(x));
    const resumed = ta.rollingMaxIndex.fromJSON(JSON.parse(JSON.stringify(live.toJSON())));
    expect(resumed.next(1)).toBe(2);
    expect(resumed.next(5)).toBe(4);
  });

  it('decays from the previous output, as TAAPI and Tulip define decay', () => {
    expect(indicator('taapi:decay')([10, 0, 0, 0], { period: 5 })).toEqual([
      10, 9.8, 9.600000000000001, 9.400000000000002,
    ]);
    const exponential = indicator('taapi:edecay')([10, 0, 0, 0], { period: 5 });
    [10, 8, 6.4, 5.12].forEach((v, i) => expect(exponential[i]).toBeCloseTo(v, 12));
  });

  it('compares the close with the forecast made for that bar', () => {
    const line = [1, 2, 3, 4, 5, 6];
    expect(indicator('taapi:fosc')(line, { period: 3 })).toEqual([NaN, NaN, NaN, 0, 0, 0]);
    // The SDK default keeps pandas-ta's next-bar forecast.
    expect(ta.forecastOscillator(line, { period: 3 }).at(-1)).toBeCloseTo(-100 / 6, 12);
  });

  it('uses close input for TAAPI MAMA and simple averages for TAAPI vosc, apo and ppo', () => {
    expect(indicator('taapi:mama')(bars)).toEqual(ta.mama(bars, { source: 'close' }));
    expect(indicator('taapi:mama')(bars)).not.toEqual(ta.mama(bars));
    const volume = bars.map((b) => b.volume);
    const vosc = indicator('taapi:vosc')(bars);
    const last = bars.length - 1;
    expect(vosc[last]).toBeCloseTo(
      (100 * (sma(volume, 5, last) - sma(volume, 10, last))) / sma(volume, 10, last),
      10,
    );
    expect(indicator('taapi:apo')(closes).at(-1)).toBeCloseTo(
      sma(closes, 12, last) - sma(closes, 26, last),
      10,
    );
    const ppo = indicator('taapi:ppo')(closes).at(-1) as { ppo: number };
    expect(ppo.ppo).toBeCloseTo(
      (100 * (sma(closes, 12, last) - sma(closes, 26, last))) / sma(closes, 26, last),
      10,
    );
  });

  it('applies TAAPI defaults for periods the SDK otherwise requires', () => {
    expect(indicator('taapi:sma')(closes).at(-1)).toBeCloseTo(
      sma(closes, 30, closes.length - 1),
      10,
    );
    expect(ta.describeIndicator('taapi:sma').required).toEqual([]);
    expect(() => ta.sma(closes)).toThrow(InputError);
  });
});

describe('discovering vendor names', () => {
  it('describes a bound name with its own defaults, warmup and vendor evidence', () => {
    const card = ta.describeIndicator('taapi:stoch');
    expect(card.name).toBe('taapi:stoch');
    expect(card.registeredName).toBe('stochastic');
    expect(card.defaults).toMatchObject({ kPeriod: 14, dPeriod: 3, smoothK: 3 });
    expect(card.warmup!).toBeGreaterThan(ta.describeIndicator('stochastic').warmup!);
    expect(card.vendor).toMatchObject({
      name: 'taapi:stoch',
      parameters: { smoothK: 3 },
      parameterNames: { kSmooth: 'smoothK' },
      evidence: 'definition',
    });
    expect(ta.describeIndicator('taapi:stochf').vendor?.evidence).toBe('definition');
    expect(ta.describeIndicator('taapi:adr').vendor?.evidence).toBe('vendorSample');
    // Only names a committed test reproduces against published vendor values carry vendorSample.
    expect(
      ta.VENDOR_ENDPOINTS.filter((e) => e.kind !== 'withheld' && e.evidence === 'vendorSample')
        .map((e) => e.endpoint)
        .sort(),
    ).toEqual(['adr', 'dss', 'williamsalligator']);
    expect(ta.describeIndicator('MININDEX').vendor).toEqual({
      name: 'MININDEX',
      parameters: { period: 30, indexBasis: 'position' },
    });
    expect(ta.describeIndicator('rsi').vendor).toBeUndefined();
  });

  it('names the report function, or the reason, for names that are not indicators', () => {
    expect(() => ta.describeIndicator('taapi:fvg')).toThrow(
      /chart report.*fairValueGapHistory from '@insiderfinance\/totalfinance\/technical-analysis'/,
    );
    expect(() => ta.describeIndicator('prevhl')).toThrow(/sessionRangeHistory/);
    expect(() => ta.describeIndicator('taapi:pd')).toThrow(/priceDirectionBalance/);
    expect(() => ta.describeIndicator('taapi:vidya')).toThrow(/standard deviation/);
    expect(() => ta.describeIndicator('notAThing')).toThrow(/unknown indicator "notAThing"/);
    expect(ta.resolveVendorEndpoint('TAAPI:FVG')?.kind).toBe('report');
    expect(ta.resolveVendorEndpoint('fvg')).toBeUndefined();
    expect(() => ta.resolveVendorEndpoint(3 as never)).toThrow(InputError);
  });

  it('finds report functions by vendor name, function name or plain words', () => {
    const top = (query: string) => ta.searchIndicators({ query }).reports?.[0]?.functionName;
    expect(top('fvg')).toBe('fairValueGapHistory');
    expect(top('taapi:fvg')).toBe('fairValueGapHistory');
    expect(top('fair value gap')).toBe('fairValueGapHistory');
    expect(top('zigzag')).toBe('zigzagStructure');
    expect(top('prevhl')).toBe('sessionRangeHistory');
    expect(top('previous high')).toBe('sessionRangeHistory');
    expect(top('trendline')).toBe('trendlineEvidence');
    expect(top('support')).toBe('supportResistanceEvidence');
    expect(top('double top')).toBe('chartPatterns');
    expect(top('volume delta')).toBe('anchoredVolumeDelta');
    expect(top('fibonacci')).toBe('fibonacciSwingRetracement');
    expect(top('divergence')).toBe('rsiPivotDivergences');
    expect(ta.searchIndicators({ query: 'rsi' }).indicators[0]?.name).toBe('rsi');
    expect(ta.searchIndicators({ query: 'fvg', category: 'momentum' }).reports).toBeUndefined();
  });

  it('never fuzzy-matches a qualified vendor name', () => {
    const pd = ta.searchIndicators({ query: 'taapi:pd' });
    expect(pd.indicators.map((r) => r.name)).not.toContain('adLine');
    expect(pd.indicators.every((r) => r.match?.kind !== 'fuzzy')).toBe(true);
    const fvg = ta.searchIndicators({ query: 'taapi:fvg' });
    expect(fvg.indicators).toEqual([]);
    // Unqualified typos still fuzzy-match.
    expect(ta.searchIndicators({ query: 'bolingerbands' }).indicators[0]?.name).toBe('bbands');
  });

  it('keeps bare smi as SMI Ergodic and resolves the TradingView name to classic SMI', () => {
    expect(ta.resolveIndicator('smi')?.name).toBe('smiErgodic');
    expect(ta.resolveIndicator('taapi:smi')?.name).toBe('stochasticMomentumIndex');
    expect(ta.resolveIndicator('Stochastic Momentum Index')?.name).toBe('stochasticMomentumIndex');
  });

  it('names the study in a parameter error even when it has no universal defaults', () => {
    expect(() => ta.vidya(closes, { short_period: 2 } as never)).toThrow(/^vidya: unknown field/);
    expect(() => ta.sma(closes, { perid: 3 } as never)).toThrow(/^sma: unknown field/);
  });
});
