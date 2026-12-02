import {
  type Calendar,
  ensureKnownKeys,
  ErrorCode,
  InputError,
  type QuantWarning,
  requireArgumentArray,
  requireArgumentObject,
  warning,
  WarningCode,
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
  /** Start of the period the bar belongs to, in Unix milliseconds. Nondecreasing across bars. */
  periodStartMs: number;
  phase: 'premarket' | 'regular' | 'postmarket' | 'closed';
}
/**
 * An exchange session calendar. `usEquities` derives New York sessions from a venue `Calendar`,
 * including holidays and early closes: premarket runs from 04:00 to the open, regular hours from
 * the open to the close, and postmarket until four hours after the close (20:00, or 17:00 after a
 * 13:00 early close). Other bars are `closed`. `exchange` takes one caller-supplied assignment per
 * bar. `hours: 'regular'` uses regular-phase bars only; `'extended'` also uses premarket and
 * postmarket bars.
 */
export type SessionCalendar =
  | { type: 'exchange'; assignments: readonly SessionAssignment[]; hours: 'regular' | 'extended' }
  | {
      type: 'usEquities';
      venue: Calendar;
      period: 'day' | 'week';
      hours: 'regular' | 'extended';
    };
/**
 * One bar's session placement. `coversOpen` is true when a feed starting at this bar observes its
 * period from the period's first eligible open.
 */
export interface SessionPlacement extends SessionAssignment {
  eligible: boolean;
  coversOpen: boolean;
}
/** Bars at least this far apart are whole sessions (daily or coarser), not intraday intervals. */
const WHOLE_SESSION_MS = 20 * 3_600_000;
/** Whole-session bars at least this long hold several sessions (weekly candles). */
const MULTI_DAY_MS = 48 * 3_600_000;
/** The smallest positive spacing between consecutive bars, or null for fewer than two bars. */
export function barIntervalOf(bars: readonly TimeBar[]): number | null {
  let interval: number | null = null;
  for (let i = 1; i < bars.length; i++) {
    const gap = bars[i]!.timestampMs - bars[i - 1]!.timestampMs;
    if (gap > 0 && (interval === null || gap < interval)) interval = gap;
  }
  return interval;
}
const minutesOf = (time: string): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clockOf = (minutes: number): string =>
  String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
// Exchange holidays and shortened sessions come from the supplied calendar. Intl converts bar instants to venue wall time.
interface NewYorkPlacement extends SessionAssignment {
  coversOpen: boolean;
  /** A whole-session bar dated on a day the venue is closed. */
  closedDay: boolean;
  /** New York date of the bar's start (or midpoint, for whole sessions). */
  date: string;
  /** New York wall-clock minute of the bar's start, with seconds as a fraction. */
  minute: number;
  /** The day's regular open and close in minutes, or null when the venue is closed. */
  openMinute: number | null;
  closeMinute: number | null;
}
function newYorkSession(parameters: {
  venue: Calendar;
  period: 'day' | 'week';
  hours: 'regular' | 'extended';
  name: string;
  /** Declared length of whole-session bars, or null for intraday bars placed by their start. */
  sessionBarMs: number | null;
}): (timestampMs: number) => NewYorkPlacement {
  const { venue, period, hours, name, sessionBarMs } = parameters;
  const wholeSessions = sessionBarMs !== null;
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
  const newYorkDate = (ms: number): string => {
    const p = Object.fromEntries(local.formatToParts(ms).map((x) => [x.type, x.value]));
    return p['year'] + '-' + p['month'] + '-' + p['day'];
  };
  const nextDate = (date: string): string =>
    new Date(Date.parse(date + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  let previousDate = '',
    periodStartMs = 0,
    open = '',
    close = '',
    postmarketClose = '',
    firstBusinessDayOfPeriod = false;
  return (timestampMs) => {
    // A daily bar's stamp varies by vendor (New York or UTC midnight, or the 09:30 open). The
    // midpoint of its declared length falls on the session's New York date for all of them.
    const reference = sessionBarMs !== null ? timestampMs + sessionBarMs / 2 : timestampMs;
    if (!Number.isFinite(new Date(timestampMs).valueOf()))
      throw new InputError(name + ': timestamp is outside the calendar date range.', {
        code: ErrorCode.InputOutOfRange,
      });
    const parts = Object.fromEntries(local.formatToParts(reference).map((p) => [p.type, p.value]));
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
          name + ': venue must supply ordered local open and close times for each business day.',
          { code: ErrorCode.InputOutOfRange },
        );
      // US extended trading ends four hours after the close: 20:00, or 17:00 after an early close.
      postmarketClose = open ? clockOf(Math.min(24 * 60, minutesOf(close) + 240)) : '';
      const civil = utcPeriodStart(Date.parse(date + 'T00:00:00Z'), period, name);
      firstBusinessDayOfPeriod =
        period === 'day' || Date.parse(venue.previousBusinessDay(date) + 'T00:00:00Z') < civil;
      // 04:00 UTC is at or just before midnight in New York, before a Sunday DST transition.
      const label = offset
        .formatToParts(civil + 4 * 3_600_000)
        .find((p) => p.type === 'timeZoneName')!.value;
      const hoursOffset = Number(label.slice(3, 6));
      periodStartMs = civil - hoursOffset * 3_600_000;
      previousDate = date;
    }
    const time = parts['hour'] + ':' + parts['minute'];
    const minute = minutesOf(time) + (((timestampMs % 60_000) + 60_000) % 60_000) / 60_000;
    const day = {
      date,
      minute,
      openMinute: open ? minutesOf(open) : null,
      closeMinute: open ? minutesOf(close) : null,
    };
    if (wholeSessions && sessionBarMs! >= MULTI_DAY_MS) {
      // A multi-day candle holds every session it covers. It belongs to the period of its midpoint,
      // trades if any covered day is a business day, and covers the period's open when it starts on
      // or before the period's first business day.
      const first = newYorkDate(timestampMs);
      const last = newYorkDate(timestampMs + sessionBarMs! - 1);
      let trades = false;
      for (let d = first; d <= last && !trades; d = nextDate(d)) trades = venue.isBusinessDay(d);
      let firstBusiness = new Date(utcPeriodStart(Date.parse(date + 'T00:00:00Z'), period, name))
        .toISOString()
        .slice(0, 10);
      for (let k = 0; k < 7 && !venue.isBusinessDay(firstBusiness); k++)
        firstBusiness = nextDate(firstBusiness);
      return {
        periodStartMs,
        phase: trades ? 'regular' : 'closed',
        coversOpen: trades && first <= firstBusiness,
        closedDay: !trades,
        ...day,
      };
    }
    if (wholeSessions)
      return {
        periodStartMs,
        phase: open ? 'regular' : 'closed',
        coversOpen: firstBusinessDayOfPeriod && open !== '',
        closedDay: !open,
        ...day,
      };
    const phase =
      !open || time < '04:00' || time >= postmarketClose
        ? 'closed'
        : time < open
          ? 'premarket'
          : time < close
            ? 'regular'
            : 'postmarket';
    // A feed that starts on the period's first business day at or before its eligible open
    // observes the whole period. Wall-clock minutes compare as strings.
    const eligibleOpen = hours === 'regular' ? open : '04:00';
    const coversOpen =
      firstBusinessDayOfPeriod &&
      eligibleOpen !== '' &&
      (time < eligibleOpen || (time === eligibleOpen && timestampMs % 60_000 === 0));
    return { periodStartMs, phase, coversOpen, closedDay: false, ...day };
  };
}

/** Session placements plus what a report must disclose about them. */
export interface SessionPlacements {
  placements: SessionPlacement[];
  /** The declared bar interval, or null when the caller did not declare one. */
  barIntervalMs: number | null;
  /** True when a declared interval of at least 20 hours reads US equities bars as whole sessions. */
  barsAsSessions: boolean;
  warnings: QuantWarning[];
}

/** Refuse a declared bar interval that is not a positive whole number of milliseconds. */
export function requireBarInterval(name: string, value: unknown): number | undefined {
  if (value === undefined) return undefined;
  if (typeof value !== 'number' || !Number.isSafeInteger(value) || value <= 0)
    throw new InputError(
      `${name}: barIntervalMs must be a positive whole number of milliseconds, such as 3_600_000 for hourly bars or 86_400_000 for daily bars. Received ${value === null ? 'null' : String(value)}.`,
      { code: ErrorCode.InputOutOfRange, context: { field: 'barIntervalMs', value } },
    );
  return value;
}

/**
 * Validate a session calendar and place every bar. Exchange assignments must be ordered and at or
 * before their bar. A supplied period counts as starting at its open only when the bar time equals
 * `periodStartMs`, because the assignments do not carry the venue's open time.
 *
 * US equities bars are placed by their start time unless the caller declares `barIntervalMs` of at
 * least 20 hours, which reads each bar as whole sessions: a daily candle is the session on the New
 * York date of its declared midpoint, and a multi-day candle holds every session it covers and
 * belongs to its midpoint's period. A declared interval longer than the requested period is refused.
 * Placement never depends on later bars. Warnings come from geometry alone: a bar runs for its
 * declared interval (or the feed's smallest spacing), or to the next bar's start if that comes
 * first, and it is flagged when the regular open (or 04:00 for extended hours) or the selected
 * session's cutoff (the regular close, or the postmarket end) falls inside it. `sessionAlignedBars`
 * declares that the feed ends every bar at those boundaries, which removes the warnings.
 */
export function placeSessionBars(parameters: {
  name: string;
  bars: readonly TimeBar[];
  calendar: SessionCalendar;
  barIntervalMs?: number;
  sessionAlignedBars?: boolean;
}): SessionPlacements {
  const { name, bars, calendar, barIntervalMs, sessionAlignedBars = false } = parameters;
  if (calendar.type === 'usEquities') {
    ensureKnownKeys(name, 'calendar', calendar, ['type', 'venue', 'period', 'hours']);
    requireOneOf(calendar.period, ['day', 'week'], name, 'calendar.period');
    requireOneOf(calendar.hours, ['regular', 'extended'], name, 'calendar.hours');
    requireArgumentObject(name, 'venue', calendar.venue);
    if (
      calendar.venue.timezone !== 'America/New_York' ||
      typeof calendar.venue.session !== 'function' ||
      typeof calendar.venue.previousBusinessDay !== 'function'
    )
      throw new InputError(
        name +
          ": usEquities requires a New York exchange Calendar such as NYSE from '@insiderfinance/totalfinance/calendars'.",
        { code: ErrorCode.InputWrongType },
      );
  } else {
    ensureKnownKeys(name, 'calendar', calendar, ['type', 'assignments', 'hours']);
    requireOneOf(calendar.hours, ['regular', 'extended'], name, 'calendar.hours');
    requireArgumentArray(name, 'calendar.assignments', calendar.assignments);
    if (calendar.assignments.length !== bars.length)
      throw new InputError(name + ': one session assignment is required per bar.', {
        code: ErrorCode.InputLengthMismatch,
        context: { bars: bars.length, assignments: calendar.assignments.length },
      });
  }
  const barsAsSessions =
    calendar.type === 'usEquities' &&
    barIntervalMs !== undefined &&
    barIntervalMs >= WHOLE_SESSION_MS;
  if (calendar.type === 'usEquities' && barIntervalMs !== undefined) {
    const periodMs = calendar.period === 'day' ? 24 * 3_600_000 : 7 * 24 * 3_600_000;
    if (barIntervalMs > periodMs)
      throw new InputError(
        `${name}: a ${calendar.period} session range needs bars no longer than one ${calendar.period}, but barIntervalMs is ${barIntervalMs}. Use period: 'week' for weekly bars, or finer bars.`,
        {
          code: ErrorCode.InputOutOfRange,
          context: { field: 'barIntervalMs', value: barIntervalMs, period: calendar.period },
        },
      );
  }
  const usSession =
    calendar.type === 'usEquities'
      ? newYorkSession({
          venue: calendar.venue,
          period: calendar.period,
          hours: calendar.hours,
          name,
          sessionBarMs: barsAsSessions ? barIntervalMs! : null,
        })
      : null;
  let previousStart: number | undefined;
  let closedDays = 0;
  const local: NewYorkPlacement[] = [];
  const placements = bars.map((bar, index) => {
    let assignment: SessionAssignment;
    let coversOpen: boolean;
    if (usSession) {
      const placed = usSession(bar.timestampMs);
      local.push(placed);
      assignment = placed;
      coversOpen = placed.coversOpen;
      if (placed.closedDay) closedDays++;
    } else {
      assignment = (calendar as { assignments: readonly SessionAssignment[] }).assignments[index]!;
      requireArgumentObject(name, 'assignment', assignment);
      ensureKnownKeys(name, 'assignment', assignment, ['periodStartMs', 'phase']);
      coversOpen = assignment.periodStartMs === bar.timestampMs;
    }
    const phase = requireOneOf(
      assignment.phase,
      ['premarket', 'regular', 'postmarket', 'closed'] as const,
      name,
      'phase',
    );
    const start = assignment.periodStartMs;
    // A whole-session bar may be stamped before its New York session starts (UTC midnight), so
    // only intraday and supplied placements must start at or before their bar.
    if (
      !Number.isSafeInteger(start) ||
      (!barsAsSessions && start > bar.timestampMs) ||
      (previousStart !== undefined && start < previousStart)
    )
      throw new InputError(name + ': periodStartMs must be ordered and at or before the bar.', {
        code: ErrorCode.InputOutOfRange,
        context: { index },
      });
    previousStart = start;
    return {
      periodStartMs: start,
      phase,
      eligible: phase === 'regular' || (calendar.hours === 'extended' && phase !== 'closed'),
      coversOpen,
    };
  });
  const warnings: QuantWarning[] = [];
  const spacing = barIntervalOf(bars);
  if (calendar.type === 'usEquities' && !barsAsSessions) {
    const interval = barIntervalMs ?? spacing;
    let crossOpen = 0,
      crossCutoff = 0;
    if (!sessionAlignedBars && interval !== null && interval < WHOLE_SESSION_MS) {
      // Geometry only: a bar runs from its start for its interval, or to the next bar's start if
      // that comes first. A gap after it proves nothing about where it ended.
      for (let i = 0; i < local.length; i++) {
        const bar = local[i]!;
        if (bar.openMinute === null || bar.closeMinute === null) continue;
        const gap =
          i + 1 < local.length ? bars[i + 1]!.timestampMs - bars[i]!.timestampMs : interval;
        const end = bar.minute + Math.min(interval, gap) / 60_000;
        const crosses = (minute: number) => bar.minute < minute && minute < end;
        const opens = calendar.hours === 'regular' ? [bar.openMinute] : [240, bar.openMinute];
        if (opens.some(crosses)) crossOpen++;
        // The selected session's end: the regular close, or the postmarket end for extended hours.
        const cutoff =
          calendar.hours === 'regular' ? bar.closeMinute : Math.min(24 * 60, bar.closeMinute + 240);
        if (crosses(cutoff)) crossCutoff++;
      }
    }
    if (crossOpen > 0)
      warnings.push(
        warning(
          WarningCode.ModelLimitation,
          `${name}: ${crossOpen} bar(s) start before the regular open${calendar.hours === 'extended' ? ' or 04:00' : ''} and may end after it. Each bar is assigned to the phase at its start time, so the opening trading inside it counts in the earlier phase. Use bars that start at the open, such as 30-minute bars or hourly bars from 09:30, and pass sessionAlignedBars: true if your feed ends each bar at the session's open and close.`,
          'warn',
          { bars: crossOpen, barIntervalMs: interval },
        ),
      );
    if (crossCutoff > 0)
      warnings.push(
        warning(
          WarningCode.ModelLimitation,
          `${name}: ${crossCutoff} bar(s) start before the ${calendar.hours === 'regular' ? 'regular close' : 'postmarket end (20:00, or 17:00 after an early close)'} and may end after it. Each bar is assigned to the phase at its start time, so trading after that cutoff inside it counts in the session. If your feed ends each bar at the session's open and close, pass sessionAlignedBars: true.`,
          'warn',
          { bars: crossCutoff, barIntervalMs: interval },
        ),
      );
    if (barIntervalMs === undefined && spacing !== null && spacing >= WHOLE_SESSION_MS)
      warnings.push(
        warning(
          WarningCode.ModelLimitation,
          `${name}: bars are at least 20 hours apart, so they look like daily bars, but each one is placed by its start time. Pass barIntervalMs: 86_400_000 to read each bar as a whole session on its New York date.`,
          'warn',
          { smallestSpacingMs: spacing },
        ),
      );
  }
  if (closedDays > 0)
    warnings.push(
      warning(
        WarningCode.SuspiciousTime,
        `${name}: ${closedDays} whole-session bar(s) fall on a day the venue is closed and are treated as closed.`,
        'warn',
        { bars: closedDays },
      ),
    );
  return { placements, barIntervalMs: barIntervalMs ?? null, barsAsSessions, warnings };
}

export interface SessionRangeInput {
  /** Closed bars in strictly increasing `timestampMs` (each bar's start time, Unix milliseconds). */
  bars: readonly TimeBar[];
  /** UTC days or weeks (weeks start on Monday), or an exchange session calendar. */
  calendar: { type: 'utc'; period: 'day' | 'week' } | SessionCalendar;
  /**
   * Declare that the first supplied period is complete from its open. Without it, the first
   * period counts as complete only when its first bar shows coverage from the start: a bar at the
   * UTC boundary; a bar at or before the venue open (regular hours) or 04:00 New York (extended
   * hours) on the period's first business day; or a bar at `periodStartMs` for exchange
   * assignments. A partial first period never becomes a `previous` range.
   */
  firstPeriodFromOpen?: boolean;
  /**
   * Declared bar length in milliseconds, for `usEquities`. At least 20 hours (such as 86_400_000)
   * reads each bar as a whole session on its New York date; shorter or omitted places each bar by
   * its start time. Placement never depends on later bars. Default: omitted.
   */
  barIntervalMs?: number;
  /**
   * Declare that the feed starts and ends every bar at the session's boundaries (the open, the
   * close and, for extended hours, 04:00 and the postmarket end), as session-aligned charts do.
   * Without it, a bar whose length crosses a boundary adds a warning. Default false.
   */
  sessionAlignedBars?: boolean;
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
    /** The declared bar interval, or null when none was declared. */
    barIntervalMs: number | null;
    /** True when a declared interval of at least 20 hours read US equities bars as whole sessions. */
    barsAsSessions: boolean;
    /** True when the caller declared that bars end at the session's boundaries. */
    sessionAlignedBars: boolean;
  }
> {
  const name = 'sessionRangeHistory';
  const timeWarnings = validateChartInput(name, input, [
    'calendar',
    'firstPeriodFromOpen',
    'barIntervalMs',
    'sessionAlignedBars',
  ]);
  const sessionAlignedBars = requireBooleanWhenPresent(
    input.sessionAlignedBars,
    name,
    'sessionAlignedBars',
  );
  const { bars, calendar, firstPeriodFromOpen = false } = input;
  requireBooleanWhenPresent(firstPeriodFromOpen, name, 'firstPeriodFromOpen');
  const barIntervalMs = requireBarInterval(name, input.barIntervalMs);
  requireArgumentObject(name, 'calendar', calendar);
  requireOneOf(calendar.type, ['utc', 'exchange', 'usEquities'], name, 'calendar.type');
  let placements: readonly SessionPlacement[];
  let placed: Omit<SessionPlacements, 'placements'> = {
    barIntervalMs: barIntervalMs ?? null,
    barsAsSessions: false,
    warnings: [],
  };
  if (calendar.type === 'utc') {
    ensureKnownKeys(name, 'calendar', calendar, ['type', 'period']);
    requireOneOf(calendar.period, ['day', 'week'], name, 'calendar.period');
    placements = bars.map((bar) => {
      const periodStartMs = utcPeriodStart(bar.timestampMs, calendar.period, name);
      return {
        periodStartMs,
        phase: 'regular',
        eligible: true,
        coversOpen: periodStartMs === bar.timestampMs,
      };
    });
  } else
    ({ placements, ...placed } = placeSessionBars({
      name,
      bars,
      calendar,
      ...(barIntervalMs === undefined ? {} : { barIntervalMs }),
      ...(sessionAlignedBars === undefined ? {} : { sessionAlignedBars }),
    }));
  let id: number | undefined,
    complete = false,
    previous: ObservedRange | null = null,
    current: ObservedRange | null = null;
  let premarket: SessionRangePoint['premarket'] = null,
    brokeHigh = false,
    brokeLow = false;
  const points = bars.map((bar, index) => {
    const { periodStartMs: start, phase, eligible, coversOpen } = placements[index]!;
    if (id !== start) {
      if (current !== null) previous = complete ? current : null;
      complete = id !== undefined || firstPeriodFromOpen || coversOpen;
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
    if (eligible) {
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
  const report = chartStudyReport(
    name,
    points,
    {
      calendar: calendar.type,
      period: calendar.type === 'exchange' ? ('supplied' as const) : calendar.period,
      hours: calendar.type === 'utc' ? ('continuous' as const) : calendar.hours,
      firstPeriodFromOpen,
      barIntervalMs: placed.barIntervalMs,
      barsAsSessions: placed.barsAsSessions,
      sessionAlignedBars: sessionAlignedBars ?? false,
    },
    timeWarnings,
  );
  report.diagnostics.warnings.push(...placed.warnings);
  return report;
}
