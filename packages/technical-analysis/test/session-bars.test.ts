import { describe, expect, it } from 'vitest';
import { NYSE } from '@totalfinance/calendars';
import * as ta from '@totalfinance/technical-analysis';

const hour = 3_600_000;
/** A New York wall-clock instant on a 2026 date before the March 8 DST change (UTC−5). */
const est = (day: number, hh: number, mm = 0) => Date.UTC(2026, 2, day, hh + 5, mm);
const bar = (timestampMs: number, high = 101, volume = 10) => ({
  timestampMs,
  open: 100,
  high,
  low: 99,
  close: 100,
  volume,
  takerBuyVolume: 6,
});

describe('intraday bars that cross the open', () => {
  it('warns when clock-aligned hourly bars start before the regular open', () => {
    const bars = [5, 6].flatMap((day) =>
      Array.from({ length: 8 }, (_, h) => bar(est(day, 9 + h), h === 0 ? 120 : 101)),
    );
    const report = ta.sessionRangeHistory({
      bars,
      calendar: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' },
    });
    expect(report.assumptions.barIntervalMs).toBe(hour);
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({
        code: 'model.limitation',
        message: expect.stringMatching(/2 bar\(s\) start before the regular open.*09:30/),
      }),
    ]);
    const delta = ta.anchoredVolumeDelta({
      bars,
      method: 'taker',
      anchor: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' },
    });
    expect(delta.diagnostics.warnings).toHaveLength(1);
    expect(delta.assumptions.barIntervalMs).toBe(hour);
  });

  it('accepts session-aligned bars, including a last bar cut short at the close', () => {
    const bars = [5, 6].flatMap((day) =>
      Array.from({ length: 7 }, (_, h) => bar(est(day, 9 + h, 30))),
    );
    const report = ta.sessionRangeHistory({
      bars,
      calendar: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' },
    });
    expect(report.diagnostics.warnings).toEqual([]);
    expect(report.value.at(-1)!.previous).toMatchObject({ high: 101, low: 99 });
  });
});

describe('daily bars on a US equities calendar', () => {
  // Two weeks of sessions, March 2–6 and 9–13, 2026. The DST change falls between them.
  const days = [2, 3, 4, 5, 6, 9, 10, 11, 12, 13];
  const daily = (stamp: (day: number) => number) =>
    days.map((day, i) => ({
      timestampMs: stamp(day),
      open: 95 + i,
      high: 100 + i,
      low: 90 + i,
      close: 96 + i,
      volume: 10,
      takerBuyVolume: 7,
    }));
  const newYorkMidnight = (day: number) => Date.UTC(2026, 2, day, day < 8 ? 5 : 4); // EST before March 8, EDT after
  const utcMidnight = (day: number) => Date.UTC(2026, 2, day);
  const atOpen = (day: number) => Date.UTC(2026, 2, day, day < 8 ? 14 : 13, 30);

  for (const [label, stamp] of [
    ['New York midnight', newYorkMidnight],
    ['UTC midnight', utcMidnight],
    ['the 09:30 open', atOpen],
  ] as const) {
    it(`reads bars stamped at ${label} as whole sessions on their New York date`, () => {
      const bars = daily(stamp);
      const weekly = ta.sessionRangeHistory({
        bars,
        calendar: { type: 'usEquities', venue: NYSE, period: 'week', hours: 'regular' },
      });
      expect(weekly.assumptions).toMatchObject({ barsAsSessions: true });
      expect(weekly.diagnostics.warnings).toEqual([]);
      expect(weekly.value[4]!.previous).toBeNull();
      expect(weekly.value[5]!.previous).toMatchObject({ open: 95, high: 104, low: 90, close: 100 });
      const dailyRanges = ta.sessionRangeHistory({
        bars,
        calendar: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'extended' },
      });
      expect(dailyRanges.value[1]!.previous).toMatchObject({ high: 100, low: 90 });
      expect(dailyRanges.value[5]!.previous).toMatchObject({ high: 104, low: 94 });
      const delta = ta.anchoredVolumeDelta({
        bars,
        method: 'taker',
        anchor: { type: 'usEquities', venue: NYSE, period: 'week', hours: 'regular' },
      });
      expect(delta.value.map((p) => p.cumulativeDelta)).toEqual([
        4, 8, 12, 16, 20, 4, 8, 12, 16, 20,
      ]);
    });
  }

  it('warns about a daily bar on a day the venue is closed', () => {
    const bars = [
      ...daily(newYorkMidnight).slice(0, 5),
      { ...daily(newYorkMidnight)[4]!, timestampMs: Date.UTC(2026, 2, 7, 5) },
    ];
    const report = ta.sessionRangeHistory({
      bars,
      calendar: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' },
    });
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({ code: 'input.suspicious_time' }),
    ]);
    expect(report.value.at(-1)!.current).toBeNull();
  });
});
