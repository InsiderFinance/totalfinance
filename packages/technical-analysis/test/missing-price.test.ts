/**
 * One missing price must show. These indicators feed each change into a running average, so from the
 * gap on they report `NaN`, as `rma`, `atr` and `adx` do, in batch, streaming and restored streams.
 */

import { describe, expect, it } from 'vitest';
import * as ta from '@totalfinance/technical-analysis';
import type { BarInput, Indicator } from '@totalfinance/technical-analysis';

type AnyIndicator = Indicator<Record<string, unknown>, unknown, unknown>;
const any = (indicator: unknown): AnyIndicator => indicator as AnyIndicator;

const LENGTH = 200;
const GAP = 120;
const closes = Array.from(
  { length: LENGTH },
  (_, i) => 100 + 5 * Math.sin(i / 3) + 2 * Math.cos(i * 1.7),
);
const bars: BarInput[] = closes.map((close, i) => ({
  open: closes[i - 1] ?? close,
  high: Math.max(close, closes[i - 1] ?? close) + 0.3 + 0.2 * Math.abs(Math.sin(i)),
  low: Math.min(close, closes[i - 1] ?? close) - 0.3 - 0.2 * Math.abs(Math.cos(i)),
  close,
  volume: 1_000 + ((i * 37) % 400),
}));

const withGap = (missing: number | undefined) => closes.map((c, i) => (i === GAP ? missing : c));
const withBarGap = (...fields: (keyof BarInput)[]) =>
  bars.map((bar, i) =>
    i === GAP ? { ...bar, ...Object.fromEntries(fields.map((field) => [field, NaN])) } : bar,
  );

/** Every number in one output: `null` and warmup slots have none, or only `NaN`. */
function numbers(value: unknown): number[] {
  if (typeof value === 'number') return [value];
  return value !== null && typeof value === 'object' ? Object.values(value).flatMap(numbers) : [];
}

const cases: [string, AnyIndicator, Record<string, unknown>, unknown[], unknown[]][] = [
  ['rsi', any(ta.rsi), {}, closes, withGap(NaN)],
  ['rsi, absent value', any(ta.rsi), {}, closes, withGap(undefined)],
  ['rsi, infinite value', any(ta.rsi), {}, closes, withGap(Infinity)],
  ['cmo with talib', any(ta.cmo), { talib: true }, closes, withGap(NaN)],
  ['stochRsi', any(ta.stochRsi), {}, closes, withGap(NaN)],
  ['connorsRsi', any(ta.connorsRsi), {}, closes, withGap(NaN)],
  ['qqe', any(ta.qqe), {}, closes, withGap(NaN)],
  ['relativeVolatilityIndex', any(ta.relativeVolatilityIndex), {}, closes, withGap(NaN)],
  ['inertia', any(ta.inertia), {}, closes, withGap(NaN)],
  ['dmi, missing high', any(ta.dmi), {}, bars, withBarGap('high')],
  ['plusDM, missing high', any(ta.plusDM), {}, bars, withBarGap('high')],
  ['plusDM, missing low', any(ta.plusDM), {}, bars, withBarGap('low')],
  ['minusDM, missing high', any(ta.minusDM), {}, bars, withBarGap('high')],
  ['adx, missing high', any(ta.adx), {}, bars, withBarGap('high')],
  ['klinger, missing close', any(ta.klinger), {}, bars, withBarGap('close')],
  ['kvo, missing close', any(ta.kvo), {}, bars, withBarGap('close')],
  ['rma, for comparison', any(ta.rma), { period: 14 }, closes, withGap(NaN)],
];

describe('one missing price', () => {
  it.each(cases)('%s: NaN from the gap on', (_, indicator, parameters, complete, gapped) => {
    const clean = indicator(complete, parameters);
    const dirty = indicator(gapped, parameters);
    expect(dirty.slice(0, GAP)).toEqual(clean.slice(0, GAP));
    expect(numbers(clean.slice(GAP)).every(Number.isFinite)).toBe(true);
    for (let i = GAP; i < LENGTH; i++) {
      const values = numbers(dirty[i]);
      expect(values.length, `bar ${i}`).toBeGreaterThan(0);
      expect(values.every(Number.isNaN), `bar ${i}: ${values.join(', ')}`).toBe(true);
    }
  });

  it.each(cases)(
    '%s: a stream agrees, saved and restored around the gap',
    (_, indicator, parameters, __, gapped) => {
      const batch = indicator(gapped, parameters);
      for (const saveAfter of [GAP - 1, GAP, GAP + 1, GAP + 20]) {
        let stream = indicator.stream(parameters);
        gapped.forEach((value, i) => {
          const point = stream.next(value);
          if (point !== null) expect(point, `bar ${i}`).toEqual(batch[i]);
          if (i === saveAfter) {
            stream = indicator.fromJSON(JSON.parse(JSON.stringify(stream.toJSON())));
          }
        });
      }
    },
  );

  it('shows a gap in a rising market, where RSI is flat at 100', () => {
    const rising = Array.from({ length: 80 }, (_, i) => (i === 50 ? NaN : 100 + i));
    const points = ta.stochRsi(rising);
    expect(points[49]).toEqual({ k: 0, d: 0 });
    for (const point of points.slice(50)) expect(point).toEqual({ k: NaN, d: NaN });
  });

  it('keeps +DM and −DM when only the close is missing, because they do not use it', () => {
    expect(ta.plusDM(withBarGap('close'))).toEqual(ta.plusDM(bars));
    expect(ta.minusDM(withBarGap('close'))).toEqual(ta.minusDM(bars));
  });
});
