import {
  addDays,
  addMonthsRule,
  addPeriod as addPeriodCore,
} from "@vestlang/vesting-math";
import type { OCFDate, VestingDayOfMonth } from "@vestlang/types";
import { daysBetween, gt, lt } from "@vestlang/utils";

export type PeriodUnit = "days" | "weeks" | "months" | "years";

// The tool surface offers `weeks`, which core's OCFPeriodType doesn't carry; map it
// to its day count and hand everything else straight to core's stepper. core
// takes the day-of-month policy directly, so there's no dummy context to build.
export function addPeriod(
  date: OCFDate,
  length: number,
  unit: PeriodUnit,
  rule: VestingDayOfMonth,
): OCFDate {
  switch (unit) {
    case "days":
      return addDays(date, length);
    case "weeks":
      return addDays(date, length * 7);
    case "months":
      return addPeriodCore(date, length, "MONTHS", rule);
    case "years":
      return addPeriodCore(date, length, "YEARS", rule);
  }
}

/**
 * Whole calendar months from `from` to `to`, plus the leftover days, both signed
 * by direction. This inverts the engine's month step under its default
 * day-of-month policy: a date k months from `from` reads back as
 * `{ diff: k, remainderDays: 0 }`.
 *
 * The two directions aren't mirror images near a month-end, because the step
 * always starts at `from` and so clamps to the month it lands in. In a non-leap
 * year, Jan 31 → Feb 28 is one whole month: that is where a one-month step from
 * Jan 31 lands. Going back, a one-month step from Feb 28 lands on Jan 28, which
 * overshoots Jan 31, so Feb 28 → Jan 31 is zero months and −28 days.
 */
export function monthsBetween(
  from: OCFDate,
  to: OCFDate,
): { diff: number; remainderDays: number } {
  const [fromYear, fromMonth] = from.split("-").map(Number);
  const [toYear, toMonth] = to.split("-").map(Number);
  const step = (months: number) => addPeriodCore(from, months, "MONTHS");

  // The calendar-month difference lands in `to`'s month. If that overshoots `to`
  // itself, the last month isn't complete, so come back one toward `from`.
  let diff = (toYear - fromYear) * 12 + (toMonth - fromMonth);
  const landing = step(diff);
  if (lt(to, from)) {
    if (lt(landing, to)) diff += 1;
  } else if (gt(landing, to)) {
    diff -= 1;
  }

  return { diff, remainderDays: daysBetween(step(diff), to) };
}

export function dateDiff(
  from: OCFDate,
  to: OCFDate,
  unit: "days" | "months",
): { diff: number; remainder_days?: number } {
  if (unit === "days") {
    return { diff: daysBetween(from, to) };
  }

  // The tool's response is snake_case.
  const { diff, remainderDays } = monthsBetween(from, to);
  return { diff, remainder_days: remainderDays };
}

/**
 * Resolve a date under a VestingDayOfMonth rule — equivalent to
 * `addMonthsRule(date, 0, rule)`, applying the rule's day-picker to the input's
 * year+month. For three of the four policies the result stays in that month.
 * VESTING_START_DAY_MINUS_ONE is the exception: it clamps the start-day
 * anniversary and then subtracts a calendar day, so a 1st-of-month input lands
 * on the prior month's last day (and a January 1st input on the prior year's
 * Dec 31).
 */
export function resolveVestingDay(
  date: OCFDate,
  rule: VestingDayOfMonth,
): OCFDate {
  return addMonthsRule(date, 0, rule);
}
