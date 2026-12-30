// Calendar-date helpers for canonical ISO dates (YYYY-MM-DD): the validity
// guard, "what's today" in the same form, comparisons, and day counting.
//
// Vestlang's own input boundaries (the grammar's DATE literal, the MCP server's
// zod schema, the evaluator's context) all reject impossible dates through this
// guard. The engine carries its own copy in @vestlang/vesting-math, and
// packages/evaluator/tests/calendar-agreement.test.ts holds the two to the same
// answers.
//
// Nothing here knows a vesting rule. Stepping a date by a period, where the
// day-of-month policy and month-end clamp come in, belongs to
// @vestlang/vesting-math.

import type { OCFDate } from "@vestlang/types";

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Days in a given 1-based month, Gregorian leap rule applied. */
export const daysInMonth = (year: number, month: number): number => {
  if (month === 2) {
    const leap = (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
    return leap ? 29 : 28;
  }
  return DAYS_IN_MONTH[month - 1];
};

/**
 * True when `s` is a real calendar date in canonical `YYYY-MM-DD` form: a 4-digit
 * year in 0001–9999, a month 01–12, and a day that exists in that month (leap
 * years included). Rejects the lexically-plausible impossibles the bare regex
 * lets through — `2025-02-31`, `2025-13-01`, `2025-00-00`, `0000-01-01`.
 */
export function isValidCalendarDate(s: string): boolean {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (year < 1 || month < 1 || month > 12) return false;
  return day >= 1 && day <= daysInMonth(year, month);
}

/**
 * Today's date as a canonical `YYYY-MM-DD` string. Read in the host's *local*
 * timezone on purpose: when a caller evaluates a schedule "as of today" without
 * naming a date, "today" should mean the user's today, not UTC's — near
 * midnight those can differ by a day.
 */
export function todayISO(): OCFDate {
  const now = new Date();
  const year = now.getFullYear();
  const month = String(now.getMonth() + 1).padStart(2, "0");
  const day = String(now.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

// Zero-padded ISO dates sort lexicographically, so string order is calendar order.
export const lt = (a: OCFDate, b: OCFDate): boolean => a < b;
export const gt = (a: OCFDate, b: OCFDate): boolean => a > b;
export const eq = (a: OCFDate, b: OCFDate): boolean => a === b;

/** The later of two dates. */
export const laterOf = (a: OCFDate, b: OCFDate): OCFDate => (a > b ? a : b);

// Epoch milliseconds at UTC midnight. `Date.UTC` would be shorter, but it remaps
// years 0–99 to 1900–1999; `setUTCFullYear` takes the year as given.
const utcMidnight = (iso: OCFDate): number => {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(0).setUTCFullYear(year, month - 1, day);
};

/**
 * Whole calendar days from `a` to `b`, negative when `b` precedes `a`. Counting
 * between UTC midnights keeps the division exact: no DST shift leaves a partial
 * day to round off.
 */
export const daysBetween = (a: OCFDate, b: OCFDate): number =>
  (utcMidnight(b) - utcMidnight(a)) / 86_400_000;
