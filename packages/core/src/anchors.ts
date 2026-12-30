// Where each statement of a canonical template starts.
//
// Every canonical statement is DATE-anchored off the one hoisted start, and each
// chains off where the previous one ended. The compiler needs that walk to place
// each statement's grid; rehydrate needs the same walk to know what `vestingStart`
// meant for each statement's held cliff. Both read it from here so the two can't
// disagree on a handoff date.

import type {
  OCFDate,
  OCFVestingDayOfMonthPolicy,
  OCFVestingScheduleSegment,
} from "@open-captable/ocf-types";
import { addPeriod } from "@vestlang/vesting-math";
import type { OCFVestingStatement } from "./types";

// A pure milestone carries no time grid in storage, so it folds on a degenerate
// one-lump grid — a single installment at `anchor + 0`. `period_type` is inert at
// `period: 0`, so its value is arbitrary but must be supplied. Both the expansion
// (the kernel folds the lump on these params) and the cursor advance (1 × 0 steps
// the cursor by zero, the milestone handoff) share this one constant.
export const MILESTONE_GRID = {
  occurrences: 1,
  period: 0,
  period_type: "DAYS",
} as const;

// The statement union is structural: only the scheduled arm carries `schedule`, so
// reading it means narrowing on the key's presence first. A pure milestone has no
// schedule, so this yields `undefined` for it.
export const scheduleOf = (
  statement: OCFVestingStatement,
): OCFVestingScheduleSegment | undefined =>
  "schedule" in statement ? statement.schedule : undefined;

// OCF gives the policy a meaning only on a schedule counted in months or years, so one
// written onto a schedule counted in days has no effect, not even on that schedule's
// cliff.
const dayOfMonthOf = (
  schedule: OCFVestingScheduleSegment | undefined,
): OCFVestingDayOfMonthPolicy | undefined =>
  schedule === undefined || schedule.period_type === "DAYS"
    ? undefined
    : schedule.vesting_day_of_month;

/** One statement of a template, with the date it starts from. */
export interface StatementAnchor {
  statement: OCFVestingStatement;
  /** The date this statement starts from. Its schedule and its cliff count from here. */
  anchor: OCFDate;
  /**
   * Which day of the month this statement's dates land on, its cliff's included. It is
   * the schedule's own `vesting_day_of_month`, where the schedule steps in months or
   * years. It is undefined, meaning the default VESTING_START_DAY, where the schedule
   * leaves the field out, where it steps in days, and for a milestone, which has no
   * schedule.
   */
  dom: OCFVestingDayOfMonthPolicy | undefined;
}

/**
 * Find the date each statement of a template starts from, taking the statements in
 * `order`. The first starts on `startDate`. Each later one starts where the schedule
 * before it ended, and a milestone, which has no schedule, takes up no time.
 *
 * Each result also carries the day-of-month policy that applies to its statement, read
 * from the statement's own schedule. The date a schedule ends on follows that
 * schedule's policy, so statements with different policies can be chained.
 *
 * `startDate` must be a real date. While a grant's start still waits on an event, its
 * runtime holds CONTINGENT_START_SENTINEL instead; don't pass that here, as there are
 * no dates to work out yet.
 */
export const statementAnchors = (
  statements: readonly OCFVestingStatement[],
  startDate: OCFDate,
): StatementAnchor[] => {
  const ordered = [...statements].sort((a, b) => a.order - b.order);
  const out: StatementAnchor[] = [];
  let anchor = startDate;
  for (const statement of ordered) {
    const schedule = scheduleOf(statement);
    const dom = dayOfMonthOf(schedule);
    out.push({ statement, anchor, dom });
    const grid = schedule ?? MILESTONE_GRID;
    // The day comes from `startDate`, not from this anchor: a grant keeps one
    // vesting day, so a handoff that landed mid-month, or was clamped by a short
    // month, doesn't carry that day into the segments after it.
    anchor = addPeriod(
      anchor,
      grid.occurrences * grid.period,
      grid.period_type,
      dom,
      startDate,
    );
  }
  return out;
};
