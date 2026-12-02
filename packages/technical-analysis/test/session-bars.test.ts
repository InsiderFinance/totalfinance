import { describe, expect, it } from 'vitest';
import { NYSE } from '@totalfinance/calendars';
import * as ta from '@totalfinance/technical-analysis';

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
    expect(report.assumptions.barIntervalMs).toBeNull();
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
    expect(delta.assumptions.barIntervalMs).toBeNull();
  });

  it('needs sessionAlignedBars to trust that the last hourly bar ends at the close', () => {
    const bars = [5, 6].flatMap((day) =>
      Array.from({ length: 7 }, (_, h) => bar(est(day, 9 + h, 30))),
    );
    const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' } as const;
    // An overnight gap cannot show where 15:30's bar ended, so each day's last bar is flagged.
    expect(ta.sessionRangeHistory({ bars, calendar }).diagnostics.warnings).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/2 bar\(s\).*regular close/) }),
    ]);
    const declared = ta.sessionRangeHistory({ bars, calendar, sessionAlignedBars: true });
    expect(declared.diagnostics.warnings).toEqual([]);
    expect(declared.assumptions.sessionAlignedBars).toBe(true);
    expect(declared.value.at(-1)!.previous).toMatchObject({ high: 101, low: 99 });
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
        barIntervalMs: 86_400_000,
      });
      expect(weekly.assumptions).toMatchObject({ barsAsSessions: true });
      expect(weekly.diagnostics.warnings).toEqual([]);
      expect(weekly.value[4]!.previous).toBeNull();
      expect(weekly.value[5]!.previous).toMatchObject({ open: 95, high: 104, low: 90, close: 100 });
      const dailyRanges = ta.sessionRangeHistory({
        bars,
        calendar: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'extended' },
        barIntervalMs: 86_400_000,
      });
      expect(dailyRanges.value[1]!.previous).toMatchObject({ high: 100, low: 90 });
      expect(dailyRanges.value[5]!.previous).toMatchObject({ high: 104, low: 94 });
      const delta = ta.anchoredVolumeDelta({
        bars,
        method: 'taker',
        anchor: { type: 'usEquities', venue: NYSE, period: 'week', hours: 'regular' },
        barIntervalMs: 86_400_000,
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
      barIntervalMs: 86_400_000,
    });
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({ code: 'input.suspicious_time' }),
    ]);
    expect(report.value.at(-1)!.current).toBeNull();
  });
});

describe('bar placement never depends on later bars', () => {
  const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' } as const;
  // Monday and Tuesday premarket bars at 08:00 New York time, then Tuesday 08:01.
  const premarket = [bar(est(2, 8), 100), bar(est(3, 8), 100), bar(est(3, 8, 1), 100)];

  it('gives an earlier bar the same result whatever follows it', () => {
    const first = (n: number) =>
      ta.sessionRangeHistory({ bars: premarket.slice(0, n), calendar }).value[0];
    const delta = (n: number) =>
      ta.anchoredVolumeDelta({ bars: premarket.slice(0, n), method: 'taker', anchor: calendar })
        .value[0];
    for (const n of [2, 3]) {
      expect(first(n)).toEqual(first(1));
      expect(delta(n)).toEqual(delta(1));
    }
    expect(first(1)!.current).toBeNull();
  });

  it('warns about undeclared daily-looking bars without changing their placement', () => {
    const report = ta.sessionRangeHistory({ bars: premarket.slice(0, 2), calendar });
    expect(report.assumptions).toMatchObject({ barIntervalMs: null, barsAsSessions: false });
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({
        message: expect.stringContaining('Pass barIntervalMs: 86_400_000'),
      }),
    ]);
  });

  it('refuses a declared interval that is not a positive whole number of milliseconds', () => {
    expect(() => ta.sessionRangeHistory({ bars: premarket, calendar, barIntervalMs: 0.5 })).toThrow(
      /barIntervalMs must be a positive whole number/,
    );
  });
});

describe('bars that cross the close', () => {
  const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'extended' } as const;
  it('warns when a bar spans the regular close and the feed trades after it that day', () => {
    // 30-minute bars at 15:45 and 16:15: the first carries a 16:05 postmarket print of 500.
    const bars = [bar(est(5, 15, 15)), bar(est(5, 15, 45), 500), bar(est(5, 16, 15))];
    const report = ta.sessionRangeHistory({ bars, calendar: { ...calendar, hours: 'regular' } });
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(/1 bar\(s\) start before the regular close/),
      }),
    ]);
  });

  it('accepts a last regular bar cut short at the close', () => {
    // Session-aligned hourly bars: the 15:30 bar ends at 16:00, where the postmarket bar starts.
    const bars = [bar(est(5, 14, 30)), bar(est(5, 15, 30)), bar(est(5, 16)), bar(est(5, 17))];
    expect(ta.sessionRangeHistory({ bars, calendar }).diagnostics.warnings).toEqual([]);
  });
});

describe('bars that cross the selected session cutoff', () => {
  it('flags a candle that spans the extended-hours end, as the reviewer reproduced', () => {
    // 30-minute candles on March 2: 04:00, then 19:45 holding a 20:05 print at 500, then 20:15.
    const candles = [bar(est(2, 4)), bar(est(2, 19, 45), 500), bar(est(2, 20, 15))];
    const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'extended' } as const;
    const report = ta.sessionRangeHistory({ bars: candles, calendar, barIntervalMs: 1_800_000 });
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/postmarket end/) }),
    ]);
    const delta = ta.anchoredVolumeDelta({
      bars: candles,
      method: 'taker',
      anchor: calendar,
      barIntervalMs: 1_800_000,
    });
    expect(delta.diagnostics.warnings).toHaveLength(1);
  });

  it('flags the last candle supplied when it may span the regular close', () => {
    const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' } as const;
    const candles = [bar(est(5, 15, 15)), bar(est(5, 15, 45), 500)];
    expect(ta.sessionRangeHistory({ bars: candles, calendar }).diagnostics.warnings).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/regular close/) }),
    ]);
  });
});

describe('declared whole-session bars', () => {
  const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' } as const;
  it('dates a bar by the midpoint of its declared length', () => {
    // A 20-hour bar from Friday 13:00 has its midpoint at Friday 23:00, not Saturday.
    const friday = bar(est(6, 13), 130);
    const report = ta.sessionRangeHistory({
      bars: [friday],
      calendar,
      barIntervalMs: 20 * 3_600_000,
    });
    expect(report.value[0]!.current).toMatchObject({ high: 130 });
    expect(report.diagnostics.warnings).toEqual([]);
  });

  it('refuses bars longer than the requested session period', () => {
    expect(() =>
      ta.sessionRangeHistory({ bars: [bar(est(2, 0))], calendar, barIntervalMs: 7 * 86_400_000 }),
    ).toThrow(/a day session range needs bars no longer than one day/);
    expect(
      ta.sessionRangeHistory({
        bars: [bar(est(2, 0))],
        calendar: { ...calendar, period: 'week' },
        barIntervalMs: 7 * 86_400_000,
      }).value,
    ).toHaveLength(1);
  });
});

describe('the reviewer reproductions on candles', () => {
  it('keeps a weekly candle whose midpoint is a holiday', () => {
    // Monday, November 23, 2026 at New York midnight; Thanksgiving falls on the 26th.
    const week = {
      timestampMs: Date.UTC(2026, 10, 23, 5),
      open: 120,
      high: 140,
      low: 110,
      close: 130,
      volume: 10,
      takerBuyVolume: 10,
    };
    const calendar = { type: 'usEquities', venue: NYSE, period: 'week', hours: 'regular' } as const;
    const range = ta.sessionRangeHistory({ bars: [week], calendar, barIntervalMs: 7 * 86_400_000 });
    expect(range.value[0]!.current).toMatchObject({ high: 140 });
    const delta = ta.anchoredVolumeDelta({
      bars: [week],
      method: 'taker',
      anchor: calendar,
      barIntervalMs: 7 * 86_400_000,
    });
    expect(delta.value[0]!.cumulativeDelta).toBe(10);
  });

  it('keeps the close warning when the next day is appended', () => {
    const candle = (day: number, hh: number, mm: number, high: number, volume: number) => ({
      timestampMs: est(day, hh, mm),
      open: 100,
      high,
      low: 100,
      close: high,
      volume,
      takerBuyVolume: volume,
    });
    const monday = [candle(2, 9, 30, 100, 1), candle(2, 15, 45, 500, 10)];
    const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' } as const;
    for (const bars of [monday, [...monday, candle(3, 9, 30, 100, 1)]]) {
      expect(
        ta.sessionRangeHistory({ bars, calendar, barIntervalMs: 1_800_000 }).diagnostics.warnings,
      ).toHaveLength(1);
      expect(
        ta.anchoredVolumeDelta({
          bars,
          method: 'taker',
          anchor: calendar,
          barIntervalMs: 1_800_000,
        }).diagnostics.warnings,
      ).toHaveLength(1);
    }
  });
});

describe('candles either match one-minute results or warn', () => {
  /** Deterministic trades on March 2–4, 2026 between 04:00 and 20:00 New York time. */
  function trades(seed: number) {
    let state = seed >>> 0;
    const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const out: { t: number; price: number; size: number; buy: boolean }[] = [];
    for (const day of [2, 3, 4])
      for (let k = 0; k < 40; k++) {
        const minute = 4 * 60 + Math.floor(next() * 16 * 60);
        out.push({
          t: est(day, 0) + minute * 60_000 + Math.floor(next() * 60) * 1000,
          price: Math.round(50 + next() * 100),
          size: 1 + Math.floor(next() * 9),
          buy: next() < 0.5,
        });
      }
    return out.sort((a, b) => a.t - b.t);
  }
  /** OHLCV candles of `minutes` length, starting `offset` minutes after New York midnight. */
  function candles(list: ReturnType<typeof trades>, minutes: number, offset: number) {
    const groups = new Map<number, typeof list>();
    for (const trade of list) {
      const midnight = est(new Date(trade.t - 5 * 3_600_000).getUTCDate(), 0);
      const step = minutes * 60_000;
      const start =
        midnight +
        offset * 60_000 +
        Math.floor((trade.t - midnight - offset * 60_000) / step) * step;
      (groups.get(start) ?? groups.set(start, []).get(start)!).push(trade);
    }
    return [...groups.entries()]
      .sort(([a], [b]) => a - b)
      .map(([timestampMs, group]) => ({
        timestampMs,
        open: group[0]!.price,
        high: Math.max(...group.map((g) => g.price)),
        low: Math.min(...group.map((g) => g.price)),
        close: group.at(-1)!.price,
        volume: group.reduce((sum, g) => sum + g.size, 0),
        takerBuyVolume: group.reduce((sum, g) => sum + (g.buy ? g.size : 0), 0),
      }));
  }
  /** Each session's final range and cumulative delta. */
  function sessions(bars: ReturnType<typeof candles>, hours: 'regular' | 'extended') {
    const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours } as const;
    const range = ta.sessionRangeHistory({ bars, calendar, firstPeriodFromOpen: true });
    const delta = ta.anchoredVolumeDelta({
      bars,
      method: 'taker',
      anchor: calendar,
      firstAnchorFromStart: true,
    });
    const byPeriod = new Map<number, unknown>();
    range.value.forEach((point, i) => {
      const cumulative = delta.value[i]!.cumulativeDelta;
      const prior = byPeriod.get(point.periodStartMs) as { cumulative: number | null } | undefined;
      byPeriod.set(point.periodStartMs, {
        current: point.current && {
          open: point.current.open,
          high: point.current.high,
          low: point.current.low,
          close: point.current.close,
        },
        cumulative: cumulative ?? prior?.cumulative ?? null,
      });
    });
    return {
      sessions: JSON.stringify([...byPeriod.entries()]),
      warned: range.diagnostics.warnings.length + delta.diagnostics.warnings.length > 0,
    };
  }

  it('never differs silently across candle sizes, offsets and hours', () => {
    let compared = 0,
      differed = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const list = trades(seed);
      const minute = candles(list, 1, 0);
      for (const hours of ['regular', 'extended'] as const) {
        const reference = sessions(minute, hours);
        expect(reference.warned, 'one-minute bars never straddle a boundary').toBe(false);
        for (const size of [5, 15, 30, 45, 60, 90])
          for (const offset of [0, 30]) {
            const result = sessions(candles(list, size, offset), hours);
            compared++;
            if (result.sessions !== reference.sessions) {
              differed++;
              expect(result.warned, `seed ${seed}, ${size}m +${offset}, ${hours}`).toBe(true);
            }
          }
      }
    }
    expect(compared).toBe(120);
    // The property is only meaningful if some aggregations really do straddle a boundary.
    expect(differed).toBeGreaterThan(10);
  });
});
