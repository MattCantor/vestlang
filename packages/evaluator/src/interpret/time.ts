import type {
  Offsets,
  PeriodTag,
  ResolutionContext,
  OCFDate,
  VestingDayOfMonth,
} from "@vestlang/types";
import {
  addPeriod,
  DEFAULT_VESTING_DAY_OF_MONTH,
} from "@vestlang/vesting-math";

// Date stepping lives once, in @vestlang/vesting-math (UTC-safe, with no
// date library), and the evaluator's own internals import it straight from there.
// Plain date comparison and day counting come from @vestlang/utils. The one piece
// that can't be shared as-is is the day-of-month policy: `addPeriod` takes it as a
// plain argument, the evaluator carries it on its resolution context. This module
// adapts `addPeriod` across that seam and names the two ways the evaluator steps
// by months: with the policy, and without it.

/**
 * The day-of-month policy that applies to one statement, given the policy asked for
 * and the unit its schedule steps in. The policy picks which day a month-stepped
 * schedule lands on, so a schedule that steps in days takes the default instead. That
 * includes a statement with no OVER/EVERY, whose single lump is typed as a day grid.
 * The statement's cliff goes by the same answer: under the default, a cliff counted in
 * months keeps the day the statement started on.
 */
export const effectiveDayOfMonth = (
  policy: VestingDayOfMonth,
  periodType: PeriodTag,
): VestingDayOfMonth =>
  periodType === "DAYS" ? DEFAULT_VESTING_DAY_OF_MONTH : policy;

/**
 * Step `months` calendar months, snapping to the day-of-month policy on the
 * context. This is the *cadence* stepper: the recurring grid and a cliff's own
 * `vestingStart` anchor land on the grant's vesting day, so e.g. a
 * `LAST_DAY_OF_MONTH` policy pulls each month to its month-end. The caller resolving
 * a cliff puts its statement's `effectiveDayOfMonth` on the context first.
 * Displacement offsets must NOT use this — see `addMonthsExact`.
 */
export const addMonthsRule = (
  iso: OCFDate,
  months: number,
  ctx: ResolutionContext,
): OCFDate => addPeriod(iso, months, "MONTHS", ctx.vesting_day_of_month);

/**
 * Step `months` calendar months as an exact duration: keep the day you started
 * on, clamping only where a shorter target month forces it (Jan 31 + 1mo → Feb
 * 28). This is the displacement stepper — a `FROM … + N months` offset or a
 * BEFORE/AFTER gate boundary is a duration, not a vesting date, so it never
 * consults the policy. It leaves `addPeriod` on its defaults, which keep the day
 * of the date being stepped, so no day-of-month is threaded.
 */
export const addMonthsExact = (iso: OCFDate, months: number): OCFDate =>
  addPeriod(iso, months, "MONTHS");

/**
 * Walk an offset list onto a date. A DAYS offset is the same exact calendar step
 * everywhere; a MONTHS offset is stepped by `monthStep` — the caller passes the
 * cadence stepper (`addMonthsRule`, policy-aware) or the exact one (`addMonthsExact`),
 * so this loop never reads the day-of-month policy itself. `negate` flips every
 * offset's sign, which inverts the whole displacement: it's how the disclosure path
 * recovers the boundary a *raw* event firing flips at from a gated-event offset (the
 * negation of `EVENT ipo - 6 months` shifts the subject date `+6 months`). The
 * forward walk and its negated inverse are the same step modulo sign, so they live
 * here once rather than in two near-identical loops.
 */
export const stepByOffsets = (
  base: OCFDate,
  offsets: Offsets,
  monthStep: (d: OCFDate, n: number) => OCFDate,
  negate = false,
): OCFDate => {
  let d = base;
  for (const o of offsets) {
    const magnitude = o.sign === "PLUS" ? o.value : -o.value;
    const signed = negate ? -magnitude : magnitude;
    d =
      o.unit === "MONTHS" ? monthStep(d, signed) : addPeriod(d, signed, "DAYS");
  }
  return d;
};
