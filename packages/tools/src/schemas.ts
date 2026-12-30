// The input pieces several tools share.

import { z } from "zod";
import { MAX_EVENTS } from "@vestlang/evaluator";
import { DEFAULT_VESTING_DAY_OF_MONTH } from "@vestlang/vesting-math";
import { VESTING_DAY_OF_MONTH_VALUES } from "@vestlang/types";
import { ISO_DATE } from "./iso-date.js";

// Consumes the canonical value array from @vestlang/types rather than re-spelling
// the four policy codes here — a dropped or renamed entry fails typecheck at the source.
export const VESTING_DAY_OF_MONTH = z.enum(VESTING_DAY_OF_MONTH_VALUES);

export const DSL_INPUT = z
  .string()
  .min(1, "dsl must not be empty")
  .describe("Vestlang DSL source (one or more statements)");

// The events map, capped at MAX_EVENTS entries. ZodRecord has no `.max()`, so the
// bound is a key-count refine applied BEFORE `.optional()` — an absent map bypasses
// it. Shared by every events-accepting tool; each supplies its own description.
export const eventsRecord = (description: string) =>
  z
    .record(z.string().min(1), ISO_DATE)
    .refine((v) => Object.keys(v).length <= MAX_EVENTS, {
      message: `events must contain at most ${MAX_EVENTS} entries`,
    })
    .optional()
    .describe(description);

export const EVAL_CONTEXT_FIELDS = {
  grant_date: ISO_DATE.describe("Grant date (YYYY-MM-DD)"),
  grant_quantity: z
    .number()
    .int("grant_quantity must be a whole number")
    .min(0, "grant_quantity must be non-negative")
    .max(
      Number.MAX_SAFE_INTEGER,
      "grant_quantity must be within the safe integer range",
    )
    .describe("Total shares granted"),
  events: eventsRecord(
    `Named events referenced by the DSL, e.g. {"ipo": "2027-06-01"}. grantDate is set automatically. At most ${MAX_EVENTS} entries.`,
  ),
  vesting_day_of_month: VESTING_DAY_OF_MONTH.optional().describe(
    `OCF vesting day-of-month policy. Defaults to ${DEFAULT_VESTING_DAY_OF_MONTH}. Applies to schedules that step in months or years, and to a cliff such a schedule counts in months from its start. It has no effect on one that steps in days or has no recurring schedule (no OVER/EVERY).`,
  ),
};

// Verification measures every gap as a percent of the grant, so grant_quantity is
// the shared denominator and cannot be 0 — the evaluate family's field, tightened
// to min-1 (the stricter bound dominates).
export const GRANT_QUANTITY_MIN_1 = EVAL_CONTEXT_FIELDS.grant_quantity
  .min(1, "grant_quantity must be at least 1")
  .describe(
    "Total shares granted (the percent-of-grant denominator; at least 1)",
  );

// A dated observation to check the schedule against: a cumulative balance snapshot
// (vested and/or unvested shares) or a discrete tranche (shares released on exactly
// that date). Same-date tranches are summed before comparison.
const SHARE_COUNT = z.number().int("share counts must be whole numbers").min(0);
export const OBSERVATION = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("balance"),
    date: ISO_DATE,
    vested: SHARE_COUNT.optional().describe(
      "Cumulative vested shares as of `date`",
    ),
    unvested: SHARE_COUNT.optional().describe("Unvested shares as of `date`"),
  }),
  z.strictObject({
    kind: z.literal("tranche"),
    date: ISO_DATE,
    amount: SHARE_COUNT.describe("Shares that vested on exactly `date`"),
  }),
]);

// How close an observed figure must sit to the prediction. One explicit setting,
// discriminated on unit — percent of grant, or an absolute share count. Omitted
// defaults to 5 percent of grant.
export const TOLERANCE = z.discriminatedUnion("kind", [
  z.strictObject({
    kind: z.literal("percent"),
    value: z
      .number()
      .min(0)
      .describe("Allowed gap as a percent of grant (5 = 5%)"),
  }),
  z.strictObject({
    kind: z.literal("shares"),
    value: SHARE_COUNT.describe("Allowed gap as an absolute share count"),
  }),
]);
