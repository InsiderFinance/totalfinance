/**
 * One missing price must show. These indicators feed each change into a running average, so from the
 * gap on they report `NaN`, as `rma` and `atr` do, in batch, streaming and restored streams.
 */

import { describe, expect, it } from 'vitest';
import * as ta from '@totalfinance/technical-analysis';
import { InputError } from '@totalfinance/core';
import type { BarInput, Indicator } from '@totalfinance/technical-analysis';

type AnyIndicator = Indicator<Record<string, unknown>, unknown, unknown>;
const any = (indicator: unknown): AnyIndicator => indicator as AnyIndicator;

const closes = Array.from({ length: 200 }, (_, i) => 100 + 5 * Math.sin(i / 3) + Math.cos(i * 1.7));
const bars: BarInput[] = closes.map((close, i) => ({
  open: closes[i - 1] ?? close,
  high: Math.max(close, closes[i - 1] ?? close) + 0.3 + 0.2 * Math.abs(Math.sin(i)),
  low: Math.min(close, closes[i - 1] ?? close) - 0.3 - 0.2 * Math.abs(Math.cos(i)),
  close,
  volume: 1_000 + ((i * 37) % 400),
}));
/** No range at all, as in an illiquid market. Klinger's volume force is 0 on every one of them. */
const flatBars: BarInput[] = bars.map((bar) => ({ ...bar, high: bar.close, low: bar.close }));

/** The first bar, inside the warmup, the bar that seeds a 14-bar average, and well after it. */
const GAPS = [0, 5, 14, 120];

interface Case {
  name: string;
  indicator: AnyIndicator;
  parameters?: Record<string, unknown>;
  series?: readonly unknown[];
  /** What the gap does to one element. The default is a `NaN` price. */
  spoil?: (element: unknown) => unknown;
  gaps?: number[];
}
const without =
  (field: keyof BarInput, value = NaN) =>
  (bar: unknown) => ({ ...(bar as BarInput), [field]: value });

const cases: Case[] = [
  { name: 'rsi', indicator: any(ta.rsi) },
  { name: 'rsi, undefined', indicator: any(ta.rsi), spoil: () => undefined },
  { name: 'rsi, null', indicator: any(ta.rsi), spoil: () => null },
  { name: 'rsi, infinite', indicator: any(ta.rsi), spoil: () => Infinity },
  { name: 'cmo with talib', indicator: any(ta.cmo), parameters: { talib: true } },
  { name: 'stochRsi', indicator: any(ta.stochRsi) },
  { name: 'connorsRsi', indicator: any(ta.connorsRsi) },
  { name: 'connorsRsi, undefined', indicator: any(ta.connorsRsi), spoil: () => undefined },
  { name: 'connorsRsi, null', indicator: any(ta.connorsRsi), spoil: () => null },
  { name: 'qqe', indicator: any(ta.qqe) },
  { name: 'relativeVolatilityIndex', indicator: any(ta.relativeVolatilityIndex) },
  {
    name: 'relativeVolatilityIndex, undefined',
    indicator: any(ta.relativeVolatilityIndex),
    spoil: () => undefined,
  },
  { name: 'inertia', indicator: any(ta.inertia) },
  { name: 'inertia, null', indicator: any(ta.inertia), spoil: () => null },
  // `ebsw` does not read the prices before bar 40, so a gap there changes nothing.
  { name: 'ebsw', indicator: any(ta.ebsw), gaps: [40, 120] },
  { name: 'ebsw, undefined', indicator: any(ta.ebsw), spoil: () => undefined, gaps: [40, 120] },
  { name: 'ebsw, null', indicator: any(ta.ebsw), spoil: () => null, gaps: [40, 120] },
  { name: 'dmi, missing high', indicator: any(ta.dmi), series: bars, spoil: without('high') },
  {
    name: 'dmi, infinite high',
    indicator: any(ta.dmi),
    series: bars,
    spoil: without('high', Infinity),
  },
  { name: 'plusDM, missing low', indicator: any(ta.plusDM), series: bars, spoil: without('low') },
  {
    name: 'minusDM, missing high',
    indicator: any(ta.minusDM),
    series: bars,
    spoil: without('high'),
  },
  { name: 'adx, missing high', indicator: any(ta.adx), series: bars, spoil: without('high') },
  { name: 'adx, missing low', indicator: any(ta.adx), series: bars, spoil: without('low') },
  {
    name: 'klinger, missing close',
    indicator: any(ta.klinger),
    series: bars,
    spoil: without('close'),
  },
  {
    name: 'klinger, missing close, no range',
    indicator: any(ta.klinger),
    series: flatBars,
    spoil: without('close'),
  },
  { name: 'kvo, missing close', indicator: any(ta.kvo), series: bars, spoil: without('close') },
  { name: 'rma, for comparison', indicator: any(ta.rma), parameters: { period: 14 } },
];
const runs = cases.flatMap((c) =>
  (c.gaps ?? GAPS).map((gap) => {
    const { name, indicator, parameters = {}, series = closes, spoil = () => NaN } = c;
    const gapped = series.map((element, i) => (i === gap ? spoil(element) : element));
    return { name, gap, indicator, parameters, series, gapped };
  }),
);

/** Every number in one output. `null`, a stream's warmup value, has none. */
function numbers(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  return value !== null && typeof value === 'object' ? Object.values(value).flatMap(numbers) : [];
}

/** All points of a stream, which is saved and restored after each of the given bars. */
function streamed(
  { indicator, parameters }: (typeof runs)[number],
  series: readonly unknown[],
  saveAfter: number[] = [],
): unknown[] {
  let stream = indicator.stream(parameters);
  return series.map((element, i) => {
    const point = stream.next(element);
    if (saveAfter.includes(i)) {
      stream = indicator.fromJSON(JSON.parse(JSON.stringify(stream.toJSON())));
    }
    return point;
  });
}

describe('one missing price', () => {
  it.each(runs)('$name at bar $gap: NaN from there on', (run) => {
    const clean = streamed(run, run.series);
    const gapped = streamed(run, run.gapped);
    expect(gapped.slice(0, run.gap)).toEqual(clean.slice(0, run.gap));
    gapped.slice(run.gap).forEach((point, i) => {
      const before = clean[run.gap + i];
      const at = `bar ${run.gap + i}`;
      if (before === null) return expect(point, at).toBeNull();
      expect(numbers(before).every(Number.isFinite), at).toBe(true);
      expect(numbers(point).length, at).toBe(numbers(before).length);
      expect(numbers(point).every(Number.isNaN), `${at}: ${numbers(point).join(', ')}`).toBe(true);
    });
  });

  it.each(runs)('$name at bar $gap: the batch call and a restored stream agree', (run) => {
    const points = streamed(run, run.gapped);
    for (const saveAfter of [run.gap - 1, run.gap, run.gap + 1, run.gap + 20]) {
      expect(streamed(run, run.gapped, [saveAfter])).toEqual(points);
    }
    if (run.gap === 0 && typeof run.series[0] === 'object') {
      expect(() => run.indicator(run.gapped, run.parameters)).toThrow(InputError);
      return;
    }
    run.indicator(run.gapped, run.parameters).forEach((value, i) => {
      if (points[i] !== null) expect(value, `bar ${i}`).toEqual(points[i]);
      else expect(numbers(value).every(Number.isNaN), `bar ${i}`).toBe(true);
    });
  });

  it('shows a gap in a rising market, where RSI is flat at 100', () => {
    const rising = Array.from({ length: 80 }, (_, i) => (i === 50 ? NaN : 100 + i));
    const points = ta.stochRsi(rising);
    expect(points[49]).toEqual({ k: 0, d: 0 });
    for (const point of points.slice(50)) expect(point).toEqual({ k: NaN, d: NaN });
  });

  it('keeps +DM and −DM when only the close is missing, because they do not use it', () => {
    const gapped = bars.map((bar, i) => (i === 120 ? { ...bar, close: NaN } : bar));
    expect(ta.plusDM(gapped)).toEqual(ta.plusDM(bars));
    expect(ta.minusDM(gapped)).toEqual(ta.minusDM(bars));
  });
});
