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
  /** The bar's interval strictly contains a session boundary its phase depends on. */
  straddles: boolean;
  /** A whole-session bar dated on a day the venue is closed. */
  closedDay: boolean;
}
function newYorkSession(parameters: {
  venue: Calendar;
  period: 'day' | 'week';
  hours: 'regular' | 'extended';
  name: string;
  barIntervalMs: number | null;
}): (timestampMs: number) => NewYorkPlacement {
  const { venue, period, hours, name, barIntervalMs } = parameters;
  const wholeSessions = barIntervalMs !== null && barIntervalMs >= WHOLE_SESSION_MS;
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
  return (timestampMs) => {
    // A daily bar's stamp varies by vendor (New York or UTC midnight, or the 09:30 open). Its
    // midpoint falls on the session's New York date for all of them.
    const reference = wholeSessions ? timestampMs + 12 * 3_600_000 : timestampMs;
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
    if (wholeSessions)
      return {
        periodStartMs,
        phase: open ? 'regular' : 'closed',
        coversOpen: firstBusinessDayOfPeriod && open !== '',
        straddles: false,
        closedDay: !open,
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
    // A bar is assigned by its start time. Flag one whose interval crosses the start of a phase it
    // feeds: the regular open, plus 04:00 for extended hours. Closes are not checked: clock-aligned
    // bars end on them, and a session-aligned feed's last bar is cut short at the close, which an
    // inferred interval cannot see.
    let straddles = false;
    if (open && barIntervalMs !== null) {
      const startMs = minutesOf(time) * 60_000 + (((timestampMs % 60_000) + 60_000) % 60_000);
      const boundaries = hours === 'regular' ? [open] : ['04:00', open];
      straddles = boundaries.some((boundary) => {
        const at = minutesOf(boundary) * 60_000;
        return startMs < at && at < startMs + barIntervalMs;
      });
    }
    return { periodStartMs, phase, coversOpen, straddles, closedDay: false };
  };
}

/** Session placements plus what a report must disclose about them. */
export interface SessionPlacements {
  placements: SessionPlacement[];
  /** Smallest positive spacing between bars, or null for fewer than two bars. */
  barIntervalMs: number | null;
  /** US equities bars at least 20 hours apart are treated as whole sessions on their New York date. */
  barsAsSessions: boolean;
  warnings: QuantWarning[];
}

/**
 * Validate a session calendar and place every bar. Exchange assignments must be ordered and at or
 * before their bar. A supplied period counts as starting at its open only when the bar time equals
 * `periodStartMs`, because the assignments do not carry the venue's open time. US equities bars at
 * least 20 hours apart are whole sessions; intraday bars are placed by their start time, with a
 * warning when a bar's inferred interval crosses the regular open (or 04:00 for extended hours).
 */
export function placeSessionBars(
  name: string,
  bars: readonly TimeBar[],
  calendar: SessionCalendar,
): SessionPlacements {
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
  const barIntervalMs = barIntervalOf(bars);
  const barsAsSessions =
    calendar.type === 'usEquities' && barIntervalMs !== null && barIntervalMs >= WHOLE_SESSION_MS;
  const usSession =
    calendar.type === 'usEquities'
      ? newYorkSession({
          venue: calendar.venue,
          period: calendar.period,
          hours: calendar.hours,
          name,
          barIntervalMs,
        })
      : null;
  let previousStart: number | undefined;
  let straddling = 0,
    closedDays = 0;
  const placements = bars.map((bar, index) => {
    let assignment: SessionAssignment;
    let coversOpen: boolean;
    if (usSession) {
      const placed = usSession(bar.timestampMs);
      assignment = placed;
      coversOpen = placed.coversOpen;
      if (placed.straddles) straddling++;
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
  if (straddling > 0)
    warnings.push(
      warning(
        WarningCode.ModelLimitation,
        `${name}: ${straddling} bar(s) start before the regular open${calendar.hours === 'extended' ? ' or 04:00' : ''} and end after it. Each bar is assigned to the phase at its start time, so the opening trading inside it counts in the earlier phase. Use session-aligned bars, such as 30-minute bars or hourly bars that start at 09:30.`,
        'warn',
        { bars: straddling, barIntervalMs },
      ),
    );
  if (closedDays > 0)
    warnings.push(
      warning(
        WarningCode.SuspiciousTime,
        `${name}: ${closedDays} whole-session bar(s) fall on a day the venue is closed and are treated as closed.`,
        'warn',
        { bars: closedDays },
      ),
    );
  return { placements, barIntervalMs, barsAsSessions, warnings };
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
    /** Smallest positive spacing between bars, or null for fewer than two bars. */
    barIntervalMs: number | null;
    /** True when US equities bars at least 20 hours apart were read as whole sessions. */
    barsAsSessions: boolean;
  }
> {
  const name = 'sessionRangeHistory';
  validateChartInput(name, input, ['calendar', 'firstPeriodFromOpen']);
  const { bars, calendar, firstPeriodFromOpen = false } = input;
  requireBooleanWhenPresent(firstPeriodFromOpen, name, 'firstPeriodFromOpen');
  requireArgumentObject(name, 'calendar', calendar);
  requireOneOf(calendar.type, ['utc', 'exchange', 'usEquities'], name, 'calendar.type');
  let placements: readonly SessionPlacement[];
  let placed: Omit<SessionPlacements, 'placements'> = {
    barIntervalMs: barIntervalOf(bars),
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
  } else ({ placements, ...placed } = placeSessionBars(name, bars, calendar));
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
  const report = chartStudyReport(name, points, {
    calendar: calendar.type,
    period: calendar.type === 'exchange' ? ('supplied' as const) : calendar.period,
    hours: calendar.type === 'utc' ? ('continuous' as const) : calendar.hours,
    firstPeriodFromOpen,
    barIntervalMs: placed.barIntervalMs,
    barsAsSessions: placed.barsAsSessions,
  });
  report.diagnostics.warnings.push(...placed.warnings);
  return report;
}
