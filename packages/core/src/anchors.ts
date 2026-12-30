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

export interface StatementAnchor {
  statement: OCFVestingStatement;
  // The date this statement's grid (and any `vestingStart`-relative cliff) hangs off.
  anchor: OCFDate;
  // The day-of-month policy for this segment, or undefined for the canonical default.
  dom: OCFVestingDayOfMonthPolicy | undefined;
}

/**
 * Walk a template's statements in `order`, giving each its anchor. The head
 * anchors on `startDate`; each later statement anchors where the previous one's
 * grid ended (occurrences × period, a milestone stepping by zero).
 *
 * OCF carries the day-of-month policy per segment, so the segment's own value wins
 * and `runtimeDom` is the fallback. The handoff to the next anchor is stepped with
 * the producing segment's policy. That only matters for an ingested template whose
 * segments disagree; vestlang writes one policy on every segment.
 *
 * `startDate` must be a real date. A caller holding the contingent-start sentinel
 * has no anchors to walk and should not call this.
 */
export const statementAnchors = (
  statements: readonly OCFVestingStatement[],
  startDate: OCFDate,
  runtimeDom: OCFVestingDayOfMonthPolicy | undefined,
): StatementAnchor[] => {
  const ordered = [...statements].sort((a, b) => a.order - b.order);
  const out: StatementAnchor[] = [];
  let anchor = startDate;
  for (const statement of ordered) {
    const schedule = scheduleOf(statement);
    const dom = schedule?.vesting_day_of_month ?? runtimeDom;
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
