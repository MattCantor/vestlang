// Policy-aware, DST-safe date math over canonical ISO dates (YYYY-MM-DD).
//
// The day-of-month policy is a plain argument, defaulting to VESTING_START_DAY.
// Comparisons are plain string comparisons: zero-padded ISO dates sort
// lexicographically, so string order is calendar order and no date library is
// needed.
//
// All stepping is done in UTC (dates built at UTC midnight, read back in UTC),
// so day arithmetic never drifts across DST transitions.

import type {
  OCFDate,
  OCFPeriodType,
  OCFVestingDayOfMonthPolicy,
} from "@open-captable/ocf-types";
import { assertNever } from "./assert.js";

/**
 * The day-of-month policy that applies when a grant doesn't name one. Whoever
 * stores a grant may leave this value out, and whoever reads it back fills it in
 * again, so both sides have to use this constant: if they disagreed, a reloaded
 * grant would vest on different days.
 */
export const DEFAULT_VESTING_DAY_OF_MONTH: OCFVestingDayOfMonthPolicy =
  "VESTING_START_DAY";

// ISO-string ↔ Date (UTC midnight).
//
// Both directions go through explicit components rather than string parsing /
// `toISOString()`. The string paths mishandle the year at both ends: `Date.UTC`
// (and `new Date(year, …)`) remap years 0–99 to 1900–1999, and `toISOString()`
// switches to extended notation (`+010000-…`) above year 9999, which then gets
// truncated to a malformed date. `setUTCFullYear` takes the full year verbatim,
// so building this way is exact across the whole 0001–9999 range.
const pad = (n: number, width: number): string =>
  String(n).padStart(width, "0");

const utcMidnight = (year: number, monthIdx: number, day: number): Date => {
  const d = new Date(0);
  d.setUTCFullYear(year, monthIdx, day);
  d.setUTCHours(0, 0, 0, 0);
  return d;
};

const toDate = (iso: OCFDate): Date => {
  const [y, m, d] = iso.split("-").map(Number);
  return utcMidnight(y, m - 1, d);
};

const toISO = (d: Date): OCFDate => {
  const y = d.getUTCFullYear();
  // A large day/week step can push the Date past the ±8.64e15 ms limit, at which
  // point every UTC getter returns NaN. Comparisons against NaN are always false,
  // so the plain `y < 1 || y > 9999` test would let it through and `pad` would
  // emit "0NaN-NaN-NaN". Reject the overflow here too, on the same range error
  // the in-bounds-year checks raise — there's no surviving year left to report.
  if (Number.isNaN(y)) {
    throw new RangeError(
      "date out of representable range 0001–9999 (arithmetic overflowed)",
    );
  }
  if (y < 1 || y > 9999) {
    throw new RangeError(
      `date out of representable range 0001–9999 (got year ${y})`,
    );
  }
  return `${pad(y, 4)}-${pad(d.getUTCMonth() + 1, 2)}-${pad(d.getUTCDate(), 2)}`;
};

/**
 * Step `months` calendar months from `iso`, picking the target day-of-month per
 * the policy and clamping to the last day of shorter months (e.g. Jan 31 + 1mo
 * → Feb 28/29).
 *
 * `origin` is the date whose day-of-month the VESTING_START policy targets. It
 * defaults to `iso` — the date we're stepping from — which reproduces the
 * plain "keep the day you started on" behavior. Callers walking a chain across
 * several segments pass the chain's first date instead, which is the policy: a
 * grant keeps one vesting day, the origin's, and every MONTHS segment anchors to
 * it. A preceding DAYS segment can hand off mid-month (Jan 31 + 27d → Feb 27),
 * and a short month can clamp the handoff (Feb has no 31st), but neither sticks
 * — this step targets the origin day and clamps to the month's last day only
 * where the calendar forces it. Only this policy reads `origin`; the others
 * target a fixed day regardless.
 */
export function addMonthsRule(
  iso: OCFDate,
  months: number,
  dayOfMonth: OCFVestingDayOfMonthPolicy = DEFAULT_VESTING_DAY_OF_MONTH,
  origin: OCFDate = iso,
): OCFDate {
  const d = toDate(iso);

  // Target (year, month) in UTC.
  const y0 = d.getUTCFullYear();
  const m0 = d.getUTCMonth();
  const mSum = m0 + months;
  const ty = y0 + Math.floor(mSum / 12);
  const tm = ((mSum % 12) + 12) % 12;

  // Last day of the target month in UTC: day 0 of the next month.
  const lastDay = utcMidnight(ty, tm + 1, 0).getUTCDate();

  const pickDay = (): number => {
    // Every policy resolves through this switch — no numeric/parseInt branch.
    // Exhaustive over the four OCF policies, so a fifth member is a typecheck
    // error at the `assertNever` default rather than a silent fall-through.
    switch (dayOfMonth) {
      case "VESTING_START_DAY":
        // Track the grant's vesting day, clamped down on short months.
        return Math.min(toDate(origin).getUTCDate(), lastDay);
      case "FIRST_DAY_OF_MONTH":
        return 1;
      case "LAST_DAY_OF_MONTH":
        return lastDay;
      case "VESTING_START_DAY_MINUS_ONE":
        // The same clamped anniversary as VESTING_START_DAY, a calendar day
        // earlier. The −1 is applied as a date, not an integer: utcMidnight
        // normalizes a day of 0 to the prior month's last day (and a January
        // target to the prior year's Dec 31), so a clamped 1st underflows
        // correctly instead of becoming a bogus day-0.
        return Math.min(toDate(origin).getUTCDate(), lastDay) - 1;
      default:
        return assertNever(dayOfMonth);
    }
  };

  return toISO(utcMidnight(ty, tm, pickDay()));
}

// Step `n` calendar days in UTC. `setUTCDate` rolls months/years correctly and
// is timezone-independent; a local-time stepper would drift a day across DST.
export const addDays = (iso: OCFDate, n: number): OCFDate => {
  const d = toDate(iso);
  d.setUTCDate(d.getUTCDate() + n);
  return toISO(d);
};

/**
 * Step `units` of `periodType` from `start`. YEARS are months × 12 (so the same
 * day-of-month clamping applies). DAYS ignore the day-of-month policy.
 *
 * `origin` is forwarded to the month stepper (see `addMonthsRule`), which targets
 * the origin's day-of-month — the grant's single vesting day. It defaults to
 * `start`, so callers that don't chain get the usual step-from-start behavior.
 * DAYS ignore it.
 */
export const addPeriod = (
  start: OCFDate,
  units: number,
  periodType: OCFPeriodType,
  dayOfMonth: OCFVestingDayOfMonthPolicy = DEFAULT_VESTING_DAY_OF_MONTH,
  origin: OCFDate = start,
): OCFDate => {
  switch (periodType) {
    case "DAYS":
      return addDays(start, units);
    case "MONTHS":
      return addMonthsRule(start, units, dayOfMonth, origin);
    case "YEARS":
      return addMonthsRule(start, units * 12, dayOfMonth, origin);
  }
};

// Where the next segment of a graded (multi-tranche) schedule begins. A segment
// covers `occurrences` periods of `period` units each, so its end — and the start
// of whatever follows it — is that whole span stepped forward from the anchor.
// The canonical compiler and the evaluator's chaining pre-pass both call this, so
// the chain-origin day-of-month policy (#34, #171) is computed in one place rather
// than two that could drift apart. Pass `origin` (the chain's first date) so the
// day-of-month is taken from there rather than from this segment's anchor: the
// whole grant vests on the origin's day, so a handoff that fell mid-month or got
// clamped onto a short month doesn't carry that day forward. It defaults to the
// anchor for callers that don't chain.
export const advanceCursor = (
  anchor: OCFDate,
  occurrences: number,
  period: number,
  periodType: OCFPeriodType,
  dayOfMonth: OCFVestingDayOfMonthPolicy = DEFAULT_VESTING_DAY_OF_MONTH,
  origin: OCFDate = anchor,
): OCFDate =>
  addPeriod(anchor, occurrences * period, periodType, dayOfMonth, origin);

// Comparisons on ISO YYYY-MM-DD strings (lexicographic == calendar order).
export const lt = (a: OCFDate, b: OCFDate): boolean => a < b;
export const gt = (a: OCFDate, b: OCFDate): boolean => a > b;
export const eq = (a: OCFDate, b: OCFDate): boolean => a === b;

// The later of two dates — the calendar max. Symmetric, so argument order is
// immaterial. (Callers that need a firing-wins-on-tie convention over an optional
// floor wrap this in their own asymmetric form.)
export const laterOf = (a: OCFDate, b: OCFDate): OCFDate => (a > b ? a : b);
