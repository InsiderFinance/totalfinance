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
      /**
       * The length of each bar in milliseconds, such as 60_000, 3_600_000 or 86_400_000. Shorter than
       * 20 hours places each bar by its start time and warns when a session boundary falls inside
       * it; 20 hours or more reads each candle as the sessions it overlaps. At most one `period`.
       */
      barIntervalMs: number;
      /**
       * Declare that the feed starts and ends every bar at the session's boundaries (the open, the
       * close and, for extended hours, 04:00 and the postmarket end), as session-aligned charts do,
       * so no bar straddles one, and a daily or weekly candle holds only the selected session's
       * trading. Default false.
       */
      sessionAlignedBars?: boolean;
    };
/**
 * One bar's session placement. `coversOpen` is true when a feed starting at this bar observes its
 * period from the period's first eligible open.
 */
export interface SessionPlacement extends SessionAssignment {
  eligible: boolean;
  coversOpen: boolean;
}
/** Bars at least this long are whole sessions (daily or coarser), not intraday intervals. */
const WHOLE_SESSION_MS = 20 * 3_600_000;
const minutesOf = (time: string): number =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const clockOf = (minutes: number): string =>
  String(Math.floor(minutes / 60)).padStart(2, '0') + ':' + String(minutes % 60).padStart(2, '0');
// Exchange holidays and shortened sessions come from the supplied calendar. Intl converts bar instants to venue wall time.
interface NewYorkPlacement extends SessionAssignment {
  coversOpen: boolean;
}
function newYorkSession(parameters: {
  venue: Calendar;
  period: 'day' | 'week';
  hours: 'regular' | 'extended';
  name: string;
}): (timestampMs: number, wholeSession: boolean) => NewYorkPlacement {
  const { venue, period, hours, name } = parameters;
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
    close = '',
    postmarketClose = '',
    firstBusinessDayOfPeriod = false;
  return (timestampMs, wholeSession) => {
    if (!Number.isFinite(new Date(timestampMs).valueOf()))
      throw new InputError(name + ': timestamp is outside the calendar date range.', {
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
    if (wholeSession)
      return {
        periodStartMs,
        phase: open ? 'regular' : 'closed',
        coversOpen: firstBusinessDayOfPeriod && open !== '',
      };
    const time = parts['hour'] + ':' + parts['minute'];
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
    return { periodStartMs, phase, coversOpen };
  };
}

/** One business day's session boundaries as Unix milliseconds. */
interface SessionWindow {
  date: string;
  /** 04:00 New York, the start of extended hours. */
  extendedStart: number;
  open: number;
  close: number;
  /** The postmarket end: four hours after the close, at most midnight. */
  extendedEnd: number;
}

/** Business-day session windows by New York date, and the dates a span of time touches. */
function newYorkWindows(venue: Calendar) {
  const local = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/New_York',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  });
  const offset = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York',
    timeZoneName: 'longOffset',
  });
  const dateOf = (ms: number): string => {
    const p = Object.fromEntries(local.formatToParts(ms).map((x) => [x.type, x.value]));
    return p['year'] + '-' + p['month'] + '-' + p['day'];
  };
  const nextDate = (date: string): string =>
    new Date(Date.parse(date + 'T00:00:00Z') + 86_400_000).toISOString().slice(0, 10);
  const cache = new Map<string, SessionWindow | null>();
  const windowOn = (date: string): SessionWindow | null => {
    if (cache.has(date)) return cache.get(date)!;
    const session = venue.session(date);
    let window: SessionWindow | null = null;
    if (session.isBusinessDay && session.open && session.close) {
      // Business days are weekdays, so noon's offset holds for the whole day.
      const label = offset
        .formatToParts(Date.parse(date + 'T17:00:00Z'))
        .find((p) => p.type === 'timeZoneName')!.value;
      const midnight = Date.parse(date + 'T00:00:00Z') - Number(label.slice(3, 6)) * 3_600_000;
      const at = (minute: number) => midnight + minute * 60_000;
      const close = minutesOf(session.close);
      window = {
        date,
        extendedStart: at(240),
        open: at(minutesOf(session.open)),
        close: at(close),
        extendedEnd: at(Math.min(24 * 60, close + 240)),
      };
    }
    cache.set(date, window);
    return window;
  };
  /** Session windows on every New York date that the half-open span [start, end) touches. */
  const windowsTouched = (start: number, end: number): SessionWindow[] => {
    const out: SessionWindow[] = [];
    const last = dateOf(end - 1);
    for (let date = dateOf(start); date <= last; date = nextDate(date)) {
      const window = windowOn(date);
      if (window) out.push(window);
    }
    return out;
  };
  return { windowsTouched };
}

/** Session placements plus what a report must disclose about them. */
export interface SessionPlacements {
  placements: SessionPlacement[];
  /** The declared bar length, or null for calendars that do not need one. */
  barIntervalMs: number | null;
  /** True when the calendar declared that bars end at the session's boundaries. */
  sessionAlignedBars: boolean;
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
 * US equities bars need `calendar.barIntervalMs`, and a bar spans exactly [start, start +
 * barIntervalMs), so its placement and warnings depend on no other bar. Shorter than 20 hours, a
 * bar is placed by its start time and warns when 04:00, the regular open or the selected session's
 * cutoff (the regular close, or the postmarket end) on any date it touches falls inside it, unless
 * the calendar declares `sessionAlignedBars`. From 20 hours, a candle holds every selected session
 * it overlaps, belongs to the period it overlaps most, counts as covering a period's open only when
 * it starts by that session's start, warns when it holds sessions from more than one period, and
 * warns that it may hold excluded trading unless `sessionAlignedBars` is declared. A length longer
 * than the requested period is refused. Consecutive bars whose declared spans share extended-hours
 * time warn, because that trading counts in both bars.
 */
export function placeSessionBars(parameters: {
  name: string;
  bars: readonly TimeBar[];
  calendar: SessionCalendar;
  /** The caller's input field for the calendar, named in errors: `calendar` or `anchor`. */
  field: 'calendar' | 'anchor';
}): SessionPlacements {
  const { name, bars, calendar, field } = parameters;
  let barIntervalMs: number | undefined;
  let sessionAlignedBars = false;
  if (calendar.type === 'usEquities') {
    ensureKnownKeys(name, field, calendar, [
      'type',
      'venue',
      'period',
      'hours',
      'barIntervalMs',
      'sessionAlignedBars',
    ]);
    barIntervalMs = requireBarInterval(name, calendar.barIntervalMs);
    sessionAlignedBars =
      requireBooleanWhenPresent(calendar.sessionAlignedBars, name, field + '.sessionAlignedBars') ??
      false;
    requireOneOf(calendar.period, ['day', 'week'], name, field + '.period');
    requireOneOf(calendar.hours, ['regular', 'extended'], name, field + '.hours');
    requireArgumentObject(name, field + '.venue', calendar.venue);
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
    ensureKnownKeys(name, field, calendar, ['type', 'assignments', 'hours']);
    requireOneOf(calendar.hours, ['regular', 'extended'], name, field + '.hours');
    requireArgumentArray(name, field + '.assignments', calendar.assignments);
    if (calendar.assignments.length !== bars.length)
      throw new InputError(name + ': one session assignment is required per bar.', {
        code: ErrorCode.InputLengthMismatch,
        context: { bars: bars.length, assignments: calendar.assignments.length },
      });
  }
  if (calendar.type === 'usEquities' && barIntervalMs === undefined)
    throw new InputError(
      `${name}: usEquities needs ${field}.barIntervalMs, the length of each bar, to place bars in sessions: for example 60_000 for one-minute bars, 3_600_000 for hourly bars or 86_400_000 for daily bars.`,
      { code: ErrorCode.InputMissingField, context: { field: field + '.barIntervalMs' } },
    );
  const barsAsSessions = calendar.type === 'usEquities' && barIntervalMs! >= WHOLE_SESSION_MS;
  if (calendar.type === 'usEquities') {
    const periodMs = calendar.period === 'day' ? 24 * 3_600_000 : 7 * 24 * 3_600_000;
    if (barIntervalMs! > periodMs)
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
        })
      : null;
  const windows = calendar.type === 'usEquities' ? newYorkWindows(calendar.venue) : null;
  const regular = calendar.hours === 'regular';
  // A bar spans exactly [start, start + barIntervalMs), so nothing about it depends on later bars.
  const endOf = (index: number): number => bars[index]!.timestampMs + barIntervalMs!;
  const periodOf = (date: string): number =>
    calendar.type === 'usEquities' && calendar.period === 'week'
      ? utcPeriodStart(Date.parse(date + 'T00:00:00Z'), 'week', name)
      : Date.parse(date + 'T00:00:00Z');
  let previousStart: number | undefined;
  let closedCandles = 0,
    spanningCandles = 0,
    mixedCandles = 0,
    crossOpen = 0,
    crossCutoff = 0,
    overlapping = 0;
  const placements = bars.map((bar, index) => {
    let assignment: SessionAssignment;
    let coversOpen: boolean;
    if (windows && index > 0) {
      // Overlapping spans count their shared trading twice. Shared time with no extended session
      // in it, such as the hour a New York midnight stamp loses to daylight saving, holds none.
      const sharedFrom = bar.timestampMs,
        sharedTo = endOf(index - 1);
      if (
        sharedFrom < sharedTo &&
        windows
          .windowsTouched(sharedFrom, sharedTo)
          .some((window) => window.extendedStart < sharedTo && sharedFrom < window.extendedEnd)
      )
        overlapping++;
    }
    if (usSession && windows && barsAsSessions) {
      // A candle holds every selected session it overlaps. It belongs to the period it overlaps
      // most, and it warns when it holds sessions from more than one period.
      const start = bar.timestampMs,
        end = endOf(index);
      const overlapByPeriod = new Map<number, { overlap: number; window: SessionWindow }>();
      let inSession = 0;
      for (const window of windows.windowsTouched(start, end)) {
        const from = regular ? window.open : window.extendedStart;
        const to = regular ? window.close : window.extendedEnd;
        const overlap = Math.min(end, to) - Math.max(start, from);
        if (overlap <= 0) continue;
        inSession += overlap;
        const period = periodOf(window.date);
        const held = overlapByPeriod.get(period);
        if (held) held.overlap += overlap;
        else overlapByPeriod.set(period, { overlap, window });
      }
      if (overlapByPeriod.size > 1) spanningCandles++;
      // Time in the candle outside the selected sessions (premarket, postmarket for regular hours,
      // overnight or closed days) may hold trading the session excludes.
      if (inSession > 0 && inSession < end - start && !sessionAlignedBars) mixedCandles++;
      let chosen: { overlap: number; window: SessionWindow } | undefined;
      for (const held of overlapByPeriod.values())
        if (!chosen || held.overlap > chosen.overlap) chosen = held;
      if (chosen) {
        const sessionStart = regular ? chosen.window.open : chosen.window.extendedStart;
        const placed = usSession(sessionStart, true);
        assignment = placed;
        // Complete only when the candle starts by the selected session's start on the period's
        // first business day, not merely somewhere inside it.
        coversOpen = placed.coversOpen && start <= sessionStart;
      } else {
        closedCandles++;
        const placed = usSession(start + (end - start) / 2, true);
        assignment = { periodStartMs: placed.periodStartMs, phase: 'closed' };
        coversOpen = false;
      }
    } else if (usSession && windows) {
      const placed = usSession(bar.timestampMs, false);
      assignment = placed;
      coversOpen = placed.coversOpen;
      if (!sessionAlignedBars) {
        // Geometry only: flag a bar when a session boundary on any date it touches lies inside it.
        const start = bar.timestampMs,
          end = endOf(index);
        const inside = (at: number) => start < at && at < end;
        let opens = false,
          cutoffs = false;
        for (const window of windows.windowsTouched(start, end)) {
          // Each boundary separates time the report treats differently: 04:00 starts the premarket
          // range, the open starts regular hours, and the cutoff ends the selected session.
          opens ||= inside(window.extendedStart) || inside(window.open);
          cutoffs ||= inside(regular ? window.close : window.extendedEnd);
        }
        if (opens) crossOpen++;
        if (cutoffs) crossCutoff++;
      }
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
    // A whole-session candle may be stamped before its New York session starts (UTC midnight), so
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
  if (overlapping > 0)
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${name}: ${overlapping} bar(s) start before the previous bar's span of barIntervalMs (${barIntervalMs}) ends, so trading in the shared time counts in both bars, including its volume and delta. Pass non-overlapping bars, or set barIntervalMs to the length of each bar.`,
        'warn',
        { bars: overlapping, barIntervalMs },
      ),
    );
  if (crossOpen > 0)
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${name}: ${crossOpen} bar(s) start before 04:00 or the regular open and end after it. Each bar is assigned to the phase at its start time, so the premarket or opening trading inside it counts in the earlier phase. Use bars that start at the open, such as 30-minute bars or hourly bars from 09:30, and pass sessionAlignedBars: true if your feed ends each bar at the session's open and close.`,
        'warn',
        { bars: crossOpen, barIntervalMs },
      ),
    );
  if (crossCutoff > 0)
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${name}: ${crossCutoff} bar(s) start before the ${regular ? 'regular close' : 'postmarket end (20:00, or 17:00 after an early close)'} and end after it. Each bar is assigned to the phase at its start time, so trading after that cutoff inside it counts in the session. If your feed ends each bar at the session's open and close, pass sessionAlignedBars: true.`,
        'warn',
        { bars: crossCutoff, barIntervalMs },
      ),
    );
  if (spanningCandles > 0)
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${name}: ${spanningCandles} candle(s) hold trading from more than one ${calendar.type === 'usEquities' ? calendar.period : 'period'}. Each is assigned to the ${calendar.type === 'usEquities' ? calendar.period : 'period'} it overlaps most, so its other trading lands there too. Supply candles that fit inside one ${calendar.type === 'usEquities' ? calendar.period : 'period'}.`,
        'warn',
        { candles: spanningCandles, barIntervalMs },
      ),
    );
  if (mixedCandles > 0)
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${name}: ${mixedCandles} candle(s) also span time outside the selected ${regular ? 'regular' : 'extended'} session (${regular ? 'premarket, postmarket, ' : ''}overnight or closed days), so they may hold trading the session excludes. If your candles hold only the selected session, as most daily bars do for regular hours, add sessionAlignedBars: true to the calendar.`,
        'warn',
        { candles: mixedCandles, barIntervalMs },
      ),
    );
  if (closedCandles > 0)
    warnings.push(
      warning(
        WarningCode.SuspiciousTime,
        `${name}: ${closedCandles} whole-session candle(s) overlap no ${regular ? 'regular' : 'extended'} session and are treated as closed.`,
        'warn',
        { candles: closedCandles },
      ),
    );
  return {
    placements,
    barIntervalMs: barIntervalMs ?? null,
    barsAsSessions,
    sessionAlignedBars,
    warnings,
  };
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
    /** The calendar's declared bar length, or null for calendars that do not need one. */
    barIntervalMs: number | null;
    /** True when a declared interval of at least 20 hours read US equities bars as whole sessions. */
    barsAsSessions: boolean;
    /** True when the calendar declared that bars end at the session's boundaries. */
    sessionAlignedBars: boolean;
  }
> {
  const name = 'sessionRangeHistory';
  const timeWarnings = validateChartInput(name, input, ['calendar', 'firstPeriodFromOpen']);
  const { bars, calendar, firstPeriodFromOpen = false } = input;
  requireBooleanWhenPresent(firstPeriodFromOpen, name, 'firstPeriodFromOpen');
  requireArgumentObject(name, 'calendar', calendar);
  requireOneOf(calendar.type, ['utc', 'exchange', 'usEquities'], name, 'calendar.type');
  let placements: readonly SessionPlacement[];
  let placed: Omit<SessionPlacements, 'placements'> = {
    barIntervalMs: null,
    barsAsSessions: false,
    sessionAlignedBars: false,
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
      field: 'calendar',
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
      sessionAlignedBars: placed.sessionAlignedBars,
    },
    timeWarnings,
  );
  report.diagnostics.warnings.push(...placed.warnings);
  return report;
}
