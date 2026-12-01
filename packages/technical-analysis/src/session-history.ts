import {
  type Calendar,
  ensureKnownKeys,
  ErrorCode,
  InputError,
  requireArgumentArray,
  requireArgumentObject,
} from '@totalfinance/core';
import {
  chartStudyReport,
  instant,
  validateChartInput,
  type ChartInstant,
  type ChartStudyReport,
} from './chart-data.js';
import type { TimeBar } from './resample.js';
import { requireBooleanWhenPresent, requireOneOf } from './validate.js';

export type CalendarAnchor = 'hour' | 'day' | 'week' | 'month' | 'year';
/** UTC bucket boundaries. Weeks start on Monday. */
export function utcPeriodStart(
  timestampMs: number,
  anchor: CalendarAnchor,
  operation: string,
): number {
  const date = new Date(timestampMs);
  if (!Number.isFinite(date.valueOf()))
    throw new InputError(operation + ': timestampMs is outside the UTC calendar date range.', {
      code: ErrorCode.InputOutOfRange,
      context: { timestampMs },
    });
  if (anchor === 'hour') {
    date.setUTCMinutes(0, 0, 0);
    return date.getTime();
  }
  date.setUTCHours(0, 0, 0, 0);
  if (anchor === 'week') date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  if (anchor === 'month') date.setUTCDate(1);
  if (anchor === 'year') date.setUTCMonth(0, 1);
  return date.getTime();
}
export interface SessionAssignment {
  periodStartMs: number;
  phase: 'premarket' | 'regular' | 'postmarket' | 'closed';
}
// Exchange holidays and shortened sessions come from the supplied calendar. Intl converts bar instants to venue wall time.
function newYorkSession(
  venue: Calendar,
  period: 'day' | 'week',
): (timestampMs: number) => SessionAssignment {
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  });
  const offset = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'longOffset',
  });
  let previousDate = '',
    periodStartMs = 0,
    open = '',
    close = '';
  return (timestampMs) => {
    if (!Number.isFinite(new Date(timestampMs).valueOf()))
      throw new InputError('sessionRangeHistory: timestamp is outside the calendar date range.', {
        code: ErrorCode.InputOutOfRange,
      });
    const parts = Object.fromEntries(
      local.formatToParts(timestampMs).map((p) => [p.type, p.value]),
    );
    const date = parts['year'] + '-' + parts['month'] + '-' + parts['day'];
    if (date !== previousDate) {
      const session = venue.session(date);
      open = session.isBusinessDay ? (session.open ?? '') : '';
      close = session.isBusinessDay ? (session.close ?? '') : '';
      if (
        session.isBusinessDay &&
        (!/^\d{2}:\d{2}$/.test(open) || !/^\d{2}:\d{2}$/.test(close) || open >= close)
      )
        throw new InputError(
          'sessionRangeHistory: venue must supply ordered local open and close times for each business day.',
          { code: ErrorCode.InputOutOfRange },
        );
      const civil = utcPeriodStart(Date.parse(date + 'T00:00:00Z'), period, 'sessionRangeHistory');
      // 04:00 UTC is at or just before midnight in New York, before a Sunday DST transition.
      const label = offset
        .formatToParts(civil + 4 * 3_600_000)
        .find((p) => p.type === 'timeZoneName')!.value;
      const hours = Number(label.slice(3, 6));
      periodStartMs = civil - hours * 3_600_000;
      previousDate = date;
    }
    const time = parts['hour'] + ':' + parts['minute'];
    const phase =
      !open || time < '04:00' || time >= '20:00'
        ? 'closed'
        : time < open
          ? 'premarket'
          : time < close
            ? 'regular'
            : 'postmarket';
    return { periodStartMs, phase };
  };
}
export interface SessionRangeInput {
  bars: readonly TimeBar[];
  /** Supply exchange assignments for local dates, holidays, early closes and premarket. */
  calendar:
    | { type: 'utc'; period: 'day' | 'week' }
    | { type: 'exchange'; assignments: readonly SessionAssignment[]; hours: 'regular' | 'extended' }
    | {
        type: 'usEquities';
        venue: Calendar;
        period: 'day' | 'week';
        hours: 'regular' | 'extended';
      };
  /** Set when the supplied first period is known complete from its first eligible bar. */
  firstPeriodFromOpen?: boolean;
}
export interface ObservedRange {
  start: ChartInstant;
  open: number;
  high: number;
  low: number;
  close: number;
}
export interface SessionRangePoint {
  at: ChartInstant;
  periodStartMs: number;
  previous: ObservedRange | null;
  current: ObservedRange | null;
  premarket: { high: number; low: number } | null;
  position: 'above' | 'below' | 'inside' | null;
  brokeHigh: boolean;
  brokeLow: boolean;
}
function extendRange(
  previous: ObservedRange | null,
  bar: TimeBar,
  at: ChartInstant,
): ObservedRange {
  return {
    start: previous?.start ?? at,
    open: previous?.open ?? bar.open,
    high: Math.max(previous?.high ?? bar.high, bar.high),
    low: Math.min(previous?.low ?? bar.low, bar.low),
    close: bar.close,
  };
}

/** Prior completed and developing OHLC with cumulative breaks and premarket extremes. */
export function sessionRangeHistory(input: SessionRangeInput): ChartStudyReport<
  SessionRangePoint[],
  {
    calendar: 'utc' | 'exchange' | 'usEquities';
    period: 'day' | 'week' | 'supplied';
    hours: 'regular' | 'extended' | 'continuous';
    firstPeriodFromOpen: boolean;
  }
> {
  const name = 'sessionRangeHistory';
  validateChartInput(name, input, ['calendar', 'firstPeriodFromOpen']);
  const { bars, calendar, firstPeriodFromOpen = false } = input;
  requireBooleanWhenPresent(firstPeriodFromOpen, name, 'firstPeriodFromOpen');
  requireArgumentObject(name, 'calendar', calendar);
  requireOneOf(calendar.type, ['utc', 'exchange', 'usEquities'], name, 'calendar.type');
  if (calendar.type === 'utc') {
    ensureKnownKeys(name, 'calendar', calendar, ['type', 'period']);
    requireOneOf(calendar.period, ['day', 'week'], name, 'calendar.period');
  } else if (calendar.type === 'usEquities') {
    ensureKnownKeys(name, 'calendar', calendar, ['type', 'venue', 'period', 'hours']);
    requireOneOf(calendar.period, ['day', 'week'], name, 'calendar.period');
    requireOneOf(calendar.hours, ['regular', 'extended'], name, 'calendar.hours');
    requireArgumentObject(name, 'venue', calendar.venue);
    if (
      calendar.venue.timezone !== 'America/New_York' ||
      typeof calendar.venue.session !== 'function'
    )
      throw new InputError(
        name + ': usEquities requires a New York exchange Calendar with session(date).',
        { code: ErrorCode.InputWrongType },
      );
  } else {
    ensureKnownKeys(name, 'calendar', calendar, ['type', 'assignments', 'hours']);
    requireOneOf(calendar.hours, ['regular', 'extended'], name, 'calendar.hours');
    requireArgumentArray(name, 'calendar.assignments', calendar.assignments);
    if (calendar.assignments.length !== bars.length)
      throw new InputError(name + ': one session assignment is required per bar.', {
        code: ErrorCode.InputLengthMismatch,
      });
  }
  const usSession =
    calendar.type === 'usEquities' ? newYorkSession(calendar.venue, calendar.period) : null;
  let id: number | undefined,
    complete = false,
    previous: ObservedRange | null = null,
    current: ObservedRange | null = null;
  let premarket: SessionRangePoint['premarket'] = null,
    brokeHigh = false,
    brokeLow = false;
  const points = bars.map((bar, index) => {
    let phase: SessionAssignment['phase'] = 'regular',
      start: number;
    if (calendar.type === 'utc') start = utcPeriodStart(bar.timestampMs, calendar.period, name);
    else {
      const assignment =
        calendar.type === 'usEquities' ? usSession!(bar.timestampMs) : calendar.assignments[index]!;
      requireArgumentObject(name, 'assignment', assignment);
      ensureKnownKeys(name, 'assignment', assignment, ['periodStartMs', 'phase']);
      phase = requireOneOf(
        assignment.phase,
        ['premarket', 'regular', 'postmarket', 'closed'] as const,
        name,
        'phase',
      );
      start = assignment.periodStartMs;
      if (
        !Number.isSafeInteger(start) ||
        start > bar.timestampMs ||
        (id !== undefined && start < id)
      )
        throw new InputError(name + ': periodStartMs must be ordered and at or before the bar.', {
          code: ErrorCode.InputOutOfRange,
          context: { index },
        });
    }
    if (id !== start) {
      if (current !== null) previous = complete ? current : null;
      complete = id !== undefined || firstPeriodFromOpen || start === bar.timestampMs;
      id = start;
      current = null;
      premarket = null;
      brokeHigh = false;
      brokeLow = false;
    }
    const at = instant(bars, index);
    if (phase === 'premarket')
      premarket = {
        high: Math.max(premarket?.high ?? bar.high, bar.high),
        low: Math.min(premarket?.low ?? bar.low, bar.low),
      };
    if (
      phase === 'regular' ||
      (calendar.type !== 'utc' && calendar.hours === 'extended' && phase !== 'closed')
    ) {
      current = extendRange(current, bar, at);
      if (previous) {
        brokeHigh ||= bar.high > previous.high;
        brokeLow ||= bar.low < previous.low;
      }
    }
    const position: SessionRangePoint['position'] =
      previous === null
        ? null
        : bar.close > previous.high
          ? 'above'
          : bar.close < previous.low
            ? 'below'
            : 'inside';
    return {
      at,
      periodStartMs: start,
      previous,
      current,
      premarket,
      position,
      brokeHigh,
      brokeLow,
    };
  });
  return chartStudyReport(name, points, {
    calendar: calendar.type,
    period: calendar.type === 'exchange' ? 'supplied' : calendar.period,
    hours: calendar.type === 'utc' ? 'continuous' : calendar.hours,
    firstPeriodFromOpen,
  });
}
