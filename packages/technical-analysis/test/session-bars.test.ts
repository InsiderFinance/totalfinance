import { describe, expect, it } from 'vitest';
import { NYSE } from '@totalfinance/calendars';
import * as ta from '@totalfinance/technical-analysis';

const minute = 60_000;
const hour = 3_600_000;
const day = 86_400_000;
/** A New York wall-clock instant in March 2026: EST before the March 8 DST change, EDT after. */
const est = (date: number, hh: number, mm = 0) =>
  Date.UTC(2026, 2, date, hh + (date < 8 ? 5 : 4), mm);
const bar = (timestampMs: number, high = 101, volume = 10) => ({
  timestampMs,
  open: 100,
  high,
  low: 99,
  close: 100,
  volume,
  takerBuyVolume: 6,
});
const us = (
  hours: 'regular' | 'extended',
  barIntervalMs: number,
  extra: { period?: 'day' | 'week'; sessionAlignedBars?: boolean } = {},
) =>
  ({
    type: 'usEquities',
    venue: NYSE,
    period: extra.period ?? 'day',
    hours,
    barIntervalMs,
    ...(extra.sessionAlignedBars === undefined
      ? {}
      : { sessionAlignedBars: extra.sessionAlignedBars }),
  }) as const;
const warningsOf = (bars: ta.TimeBar[], calendar: ReturnType<typeof us>) => [
  ...ta.sessionRangeHistory({ bars, calendar }).diagnostics.warnings,
  ...ta.anchoredVolumeDelta({
    bars: bars as (ta.TimeBar & { volume: number; takerBuyVolume: number })[],
    method: 'taker',
    anchor: calendar,
  }).diagnostics.warnings,
];

describe('the bar length is a required input for US equities sessions', () => {
  it('teaches the missing barIntervalMs instead of guessing it', () => {
    const calendar = { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' };
    expect(() =>
      ta.sessionRangeHistory({ bars: [bar(est(2, 10))], calendar: calendar as never }),
    ).toThrow(/usEquities needs calendar\.barIntervalMs.*60_000 for one-minute bars/);
    expect(() =>
      ta.sessionRangeHistory({ bars: [bar(est(2, 10))], calendar: us('regular', 0.5) }),
    ).toThrow(/barIntervalMs must be a positive whole number/);
  });

  it('never changes an earlier result when later bars arrive', () => {
    const premarket = [bar(est(2, 8), 100), bar(est(3, 8), 100), bar(est(3, 8, 1), 100)];
    const calendar = us('regular', minute);
    const first = (n: number) =>
      ta.sessionRangeHistory({ bars: premarket.slice(0, n), calendar }).value[0];
    for (const n of [2, 3]) expect(first(n)).toEqual(first(1));
    expect(first(1)!.current).toBeNull();
  });
});

describe('intraday bars that cross a session boundary', () => {
  it('flags clock-aligned hourly bars that start before the open', () => {
    const bars = [5, 6].flatMap((date) =>
      Array.from({ length: 8 }, (_, h) => bar(est(date, 9 + h), h === 0 ? 120 : 101)),
    );
    expect(warningsOf(bars, us('regular', hour))).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(/2 bar\(s\) start before 04:00 or the regular open/),
      }),
      expect.objectContaining({
        message: expect.stringMatching(/2 bar\(s\) start before 04:00 or the regular open/),
      }),
    ]);
  });

  it('needs sessionAlignedBars to trust that the last hourly bar ends at the close', () => {
    const bars = [5, 6].flatMap((date) =>
      Array.from({ length: 7 }, (_, h) => bar(est(date, 9 + h, 30))),
    );
    const report = ta.sessionRangeHistory({ bars, calendar: us('regular', hour) });
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({ message: expect.stringMatching(/2 bar\(s\).*regular close/) }),
    ]);
    const aligned = ta.sessionRangeHistory({
      bars,
      calendar: us('regular', hour, { sessionAlignedBars: true }),
    });
    expect(aligned.diagnostics.warnings).toEqual([]);
    expect(aligned.assumptions).toMatchObject({ barIntervalMs: hour, sessionAlignedBars: true });
    expect(aligned.value.at(-1)!.previous).toMatchObject({ high: 101, low: 99 });
  });

  it('flags a candle that spans the extended-hours end', () => {
    // 30-minute candles on March 2: 04:00, then 19:45 holding a 20:05 print at 500, then 20:15.
    const candles = [bar(est(2, 4)), bar(est(2, 19, 45), 500), bar(est(2, 20, 15))];
    expect(warningsOf(candles, us('extended', 30 * minute))).toHaveLength(2);
  });

  it('keeps a close warning whatever later bars arrive', () => {
    const monday = [bar(est(2, 9, 30)), bar(est(2, 15, 15)), bar(est(2, 15, 45), 500)];
    for (const later of [[], [bar(est(3, 9, 30))], [bar(est(3, 9, 30)), bar(est(3, 10))]])
      expect(warningsOf([...monday, ...later], us('regular', 30 * minute))).toHaveLength(2);
  });

  it('flags an overnight candle that holds the next morning’s open', () => {
    // A 12-hour candle from Sunday 22:00 to Monday 10:00 contains Monday's 04:00 and 09:30.
    const overnight = [bar(est(1, 22), 100)];
    expect(warningsOf(overnight, us('regular', 12 * hour))).toHaveLength(2);
    expect(warningsOf(overnight, us('extended', 12 * hour))).toHaveLength(2);
  });
});

describe('whole-session candles', () => {
  // Two weeks of sessions, March 2–6 and 9–13, 2026. The DST change falls between them.
  const dates = [2, 3, 4, 5, 6, 9, 10, 11, 12, 13];
  const daily = (stamp: (date: number) => number) =>
    dates.map((date, i) => ({
      timestampMs: stamp(date),
      open: 95 + i,
      high: 100 + i,
      low: 90 + i,
      close: 96 + i,
      volume: 10,
      takerBuyVolume: 7,
    }));
  const newYorkMidnight = (date: number) => est(date, 0);
  const utcMidnight = (date: number) => Date.UTC(2026, 2, date);
  const atOpen = (date: number) => est(date, 9, 30);

  for (const [label, stamp] of [
    ['New York midnight', newYorkMidnight],
    ['UTC midnight', utcMidnight],
    ['the 09:30 open', atOpen],
  ] as const) {
    it(`reads daily candles stamped at ${label} as their sessions`, () => {
      const bars = daily(stamp);
      const weekly = ta.sessionRangeHistory({
        bars,
        calendar: us('regular', day, { period: 'week', sessionAlignedBars: true }),
      });
      expect(weekly.assumptions).toMatchObject({ barsAsSessions: true });
      expect(weekly.diagnostics.warnings).toEqual([]);
      expect(weekly.value[4]!.previous).toBeNull();
      expect(weekly.value[5]!.previous).toMatchObject({ open: 95, high: 104, low: 90, close: 100 });
      const dailyRanges = ta.sessionRangeHistory({
        bars,
        calendar: us('regular', day, { sessionAlignedBars: true }),
      });
      expect(dailyRanges.value[1]!.previous).toMatchObject({ high: 100, low: 90 });
      expect(dailyRanges.value[5]!.previous).toMatchObject({ high: 104, low: 94 });
      const delta = ta.anchoredVolumeDelta({
        bars,
        method: 'taker',
        anchor: us('regular', day, { period: 'week', sessionAlignedBars: true }),
      });
      expect(delta.value.map((p) => p.cumulativeDelta)).toEqual([
        4, 8, 12, 16, 20, 4, 8, 12, 16, 20,
      ]);
    });
  }

  it('warns that a regular-hours daily candle may hold extended trading unless declared', () => {
    const bars = daily(newYorkMidnight);
    expect(
      ta.sessionRangeHistory({ bars, calendar: us('regular', day) }).diagnostics.warnings,
    ).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(
          /10 candle\(s\) also span time outside the selected regular session/,
        ),
      }),
    ]);
  });

  it('warns about a candle on a day the venue is closed', () => {
    const saturday = { ...daily(newYorkMidnight)[4]!, timestampMs: est(7, 0) };
    const report = ta.sessionRangeHistory({
      bars: [...daily(newYorkMidnight).slice(0, 5), saturday],
      calendar: us('regular', day, { sessionAlignedBars: true }),
    });
    expect(report.diagnostics.warnings).toEqual([
      expect.objectContaining({ code: 'input.suspicious_time' }),
    ]);
    expect(report.value.at(-1)!.current).toBeNull();
  });

  it('keeps a 20-hour Friday candle on Friday', () => {
    const report = ta.sessionRangeHistory({
      bars: [bar(est(6, 13), 130)],
      calendar: us('regular', 20 * hour, { sessionAlignedBars: true }),
    });
    expect(report.value[0]!.current).toMatchObject({ high: 130 });
  });

  it('keeps a weekly candle whose midpoint is a holiday', () => {
    // Monday, November 23, 2026 at New York midnight; Thanksgiving falls on the 26th.
    const week = { ...bar(Date.UTC(2026, 10, 23, 5), 140), takerBuyVolume: 10 };
    const calendar = us('regular', 7 * day, { period: 'week', sessionAlignedBars: true });
    expect(ta.sessionRangeHistory({ bars: [week], calendar }).value[0]!.current).toMatchObject({
      high: 140,
    });
    expect(
      ta.anchoredVolumeDelta({ bars: [week], method: 'taker', anchor: calendar }).value[0]!
        .cumulativeDelta,
    ).toBe(10);
  });

  it('warns when a candle holds sessions from two weeks', () => {
    // Four-day candles from March 9, 13 and 17: the second holds Friday the 13th and Monday the 16th.
    const candles = [9, 13, 17].map((date) => bar(est(date, 0)));
    const warnings = warningsOf(
      candles,
      us('regular', 4 * day, { period: 'week', sessionAlignedBars: true }),
    );
    expect(warnings).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(/1 candle\(s\) hold trading from more than one week/),
      }),
      expect.objectContaining({
        message: expect.stringMatching(/1 candle\(s\) hold trading from more than one week/),
      }),
    ]);
  });

  it('refuses candles longer than the requested period', () => {
    expect(() =>
      ta.sessionRangeHistory({ bars: [bar(est(2, 0))], calendar: us('regular', 7 * day) }),
    ).toThrow(/a day session range needs bars no longer than one day/);
  });
});

describe('candles either match one-minute results or warn', () => {
  /** Deterministic trades on March 2–4, 2026, mostly 04:00–20:00 New York time, some overnight. */
  function trades(seed: number) {
    let state = seed >>> 0;
    const next = () => (state = (Math.imul(state, 1664525) + 1013904223) >>> 0) / 2 ** 32;
    const out: { t: number; price: number; size: number; buy: boolean }[] = [];
    for (const date of [2, 3, 4])
      for (let k = 0; k < 40; k++) {
        const at =
          next() < 0.85 ? 4 * 60 + Math.floor(next() * 16 * 60) : Math.floor(next() * 24 * 60);
        out.push({
          t: est(date, 0) + at * minute + Math.floor(next() * 60) * 1000,
          price: Math.round(50 + next() * 100),
          size: 1 + Math.floor(next() * 9),
          buy: next() < 0.5,
        });
      }
    return out.sort((a, b) => a.t - b.t);
  }
  /** OHLCV candles of `length` minutes, starting `offset` minutes after New York midnight. */
  function candles(list: ReturnType<typeof trades>, length: number, offset: number) {
    const groups = new Map<number, typeof list>();
    for (const trade of list) {
      const midnight = est(new Date(trade.t - 5 * hour).getUTCDate(), 0);
      const step = length * minute;
      const start =
        midnight +
        offset * minute +
        Math.floor((trade.t - midnight - offset * minute) / step) * step;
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
  /** Each period's final range and cumulative delta, and whether either report warned. */
  function sessions(bars: ReturnType<typeof candles>, calendar: ReturnType<typeof us>) {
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
      sessions: JSON.stringify([...byPeriod.values()]),
      warned: range.diagnostics.warnings.length + delta.diagnostics.warnings.length > 0,
    };
  }

  it('never differs silently across intraday candle sizes, offsets and hours', () => {
    let compared = 0,
      differed = 0;
    for (const seed of [1, 2, 3, 4, 5]) {
      const list = trades(seed);
      for (const hours of ['regular', 'extended'] as const) {
        const reference = sessions(candles(list, 1, 0), us(hours, minute));
        expect(reference.warned, 'one-minute bars never straddle a boundary').toBe(false);
        for (const size of [5, 15, 30, 45, 60, 90, 240, 720, 1200, 1440])
          for (const offset of [0, 30]) {
            const bars = candles(list, size, offset);
            const calendar = us(hours, size * minute);
            const result = sessions(bars, calendar);
            compared++;
            if (result.sessions !== reference.sessions) {
              differed++;
              expect(result.warned, `seed ${seed}, ${size}m +${offset}, ${hours}`).toBe(true);
            }
            // Appending bars never changes an earlier point.
            const full = ta.sessionRangeHistory({ bars, calendar }).value;
            for (let n = 1; n < bars.length; n += 5)
              expect(ta.sessionRangeHistory({ bars: bars.slice(0, n), calendar }).value).toEqual(
                full.slice(0, n),
              );
          }
      }
    }
    expect(compared).toBe(200);
    expect(differed).toBeGreaterThan(10);
  });

  it('never differs silently for daily candles, and matches when they hold only the session', () => {
    for (const seed of [6, 7, 8]) {
      const list = trades(seed);
      const reference = sessions(candles(list, 1, 0), us('regular', minute));
      // Daily candles from every trade carry extended-hours prices, so they must warn.
      const everything = sessions(candles(list, 24 * 60, 0), us('regular', day));
      if (everything.sessions !== reference.sessions) expect(everything.warned).toBe(true);
      // Daily candles from regular-session trades match exactly once declared session-aligned.
      const regularOnly = list.filter((trade) => {
        const midnight = est(new Date(trade.t - 5 * hour).getUTCDate(), 0);
        const at = (trade.t - midnight) / minute;
        return at >= 9 * 60 + 30 && at < 16 * 60;
      });
      const aligned = sessions(
        candles(regularOnly, 24 * 60, 0),
        us('regular', day, { sessionAlignedBars: true }),
      );
      expect(aligned).toEqual({ sessions: reference.sessions, warned: false });
    }
  });
});

describe('the reviewer reproductions at 3bc9469', () => {
  it('does not treat a candle that starts mid-session as covering the period open', () => {
    // Extended hours, 20-hour candles: Friday March 6 from 13:00, then Monday from 04:00.
    const candles = [
      { ...bar(est(6, 13), 100), volume: 1, takerBuyVolume: 1 },
      { ...bar(est(9, 4), 110), volume: 1, takerBuyVolume: 1 },
    ];
    const calendar = us('extended', 20 * hour);
    const range = ta.sessionRangeHistory({ bars: candles, calendar }).value;
    expect(range[1]).toMatchObject({ previous: null, brokeHigh: false });
    const delta = ta.anchoredVolumeDelta({ bars: candles, method: 'taker', anchor: calendar });
    expect(delta.value[0]!.cumulativeDelta).toBeNull();
  });

  it('warns that a daily candle may hold trading after the extended session', () => {
    const candle = [{ ...bar(est(2, 0), 500), volume: 10, takerBuyVolume: 10 }];
    const warnings = warningsOf(candle, us('extended', day));
    expect(warnings).toHaveLength(2);
    for (const warning of warnings)
      expect(warning.message).toMatch(/outside the selected extended session/);
  });

  it('warns when a regular-hours candle crosses 04:00 into the premarket range', () => {
    const candles = [bar(est(2, 3, 45), 120), bar(est(2, 9, 30))];
    const warnings = warningsOf(candles, us('regular', 30 * minute));
    expect(warnings).toHaveLength(2);
    for (const warning of warnings) expect(warning.message).toMatch(/start before 04:00/);
  });

  it('keeps a whole-session candle on the same day whatever follows it', () => {
    const calendar = us('regular', day);
    const alone = ta.sessionRangeHistory({ bars: [bar(est(2, 15))], calendar }).value[0];
    const followed = ta.sessionRangeHistory({
      bars: [bar(est(2, 15)), bar(est(3, 10))],
      calendar,
    }).value[0];
    expect(followed).toEqual(alone);
    // Monday 15:00 to Tuesday 15:00 holds more of Tuesday's regular session than Monday's.
    expect(alone!.periodStartMs).toBe(est(3, 0));
  });
});

describe('overlapping bars', () => {
  // Sell 1 at 09:30, buy 10 at 10:15, sell 15 at 10:45 on Monday March 2: net delta −6.
  const candle = (timestampMs: number, volume: number, takerBuyVolume: number) => ({
    ...bar(timestampMs),
    volume,
    takerBuyVolume,
  });
  const deltaOf = (bars: ReturnType<typeof candle>[], barIntervalMs: number) => {
    const report = ta.anchoredVolumeDelta({
      bars,
      method: 'taker',
      anchor: us('regular', barIntervalMs),
    });
    return { delta: report.value.at(-1)!.cumulativeDelta, warnings: report.diagnostics.warnings };
  };

  it('warns when hourly candles overlap, because their shared trading counts twice', () => {
    const adjacent = deltaOf([candle(est(2, 9, 30), 11, 10), candle(est(2, 10, 30), 15, 0)], hour);
    expect(adjacent).toEqual({ delta: -6, warnings: [] });
    const overlapping = deltaOf([candle(est(2, 9, 30), 11, 10), candle(est(2, 10), 25, 10)], hour);
    expect(overlapping.delta).toBe(4);
    expect(overlapping.warnings).toEqual([
      expect.objectContaining({
        message: expect.stringMatching(/1 bar\(s\) start before the previous bar's span/),
      }),
    ]);
  });

  it('does not warn for the hour daylight saving removes from New York midnight stamps', () => {
    const weekly = [bar(est(2, 0)), bar(est(9, 0))];
    expect(est(9, 0) - est(2, 0)).toBe(7 * day - hour);
    expect(
      warningsOf(weekly, us('regular', 7 * day, { period: 'week', sessionAlignedBars: true })),
    ).toEqual([]);
  });

  it('names the anchor field when anchoredVolumeDelta lacks the bar length', () => {
    expect(() =>
      ta.anchoredVolumeDelta({
        bars: [candle(est(2, 10), 1, 1)],
        method: 'taker',
        anchor: { type: 'usEquities', venue: NYSE, period: 'day', hours: 'regular' } as never,
      }),
    ).toThrow(/usEquities needs anchor\.barIntervalMs/);
  });
});
