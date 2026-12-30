// What the compiler takes in, beyond the types OCF publishes: a name for one
// statement of a template, and the per-grant runtime a template is compiled against.

import type {
  OCFDate,
  OCFMilestoneVestingStatement,
  OCFPeriodType,
  OCFScheduledVestingStatement,
  OCFVestingDayOfMonthPolicy,
} from "@open-captable/ocf-types";

// OCF inlines the statement union inside OCFVestingTermsV2 and exports no standalone
// name for it, so it gets one here. A scheduled statement carries a `schedule` (and
// may also carry an `event_condition`); a pure milestone carries an
// `event_condition` and omits `schedule` entirely. The milestone arm having no
// `schedule` key — rather than `schedule?: never` — is why reads of `.schedule` must
// narrow on its presence first.
export type OCFVestingStatement =
  | OCFScheduledVestingStatement
  | OCFMilestoneVestingStatement;

// Anchoring is implicit: every statement takes its start from the one per-grant
// date, `startDate` below, chained by `order`. The template carries no
// per-statement anchor. A contingent start (the calendar date isn't known until a
// named event fires) is no exception: its startDate is the far-future
// CONTINGENT_START_SENTINEL, and the contingency itself is kept outside the
// template, in a reserved `evt:start` sidecar entry that whoever wrote it
// re-derives on reload. Carta has exactly one date-typed vestingStartDate per grant
// and no event-typed vesting start, which is why the anchor is always that one date.

/**
 * The part of a grant's runtime that doesn't depend on any event having fired.
 * Allocation has no field here because there is no choice to make: it is always
 * cumulative round-down.
 */
export interface RuntimeBase {
  /**
   * The vesting start, where the first statement's grid begins. While a start still
   * waits on an event this holds CONTINGENT_START_SENTINEL (`9999-12-31`). The
   * compiler recognizes that value and emits no tranches, rather than running a
   * grid off it and overflowing the date math past year 9999.
   */
  startDate?: OCFDate;
  /**
   * When given, amounts scheduled before this date are held back and emitted as a
   * single tranche on it: an implicit cliff at grant.
   */
  grantDate?: OCFDate;
  /**
   * The day of the month tranches land on, for statements whose schedule doesn't
   * set its own. Left out, it is VESTING_START_DAY.
   */
  vestingDayOfMonth?: OCFVestingDayOfMonthPolicy;
}

/**
 * One named event that has happened, and when. `event_id` matches the id in a
 * statement's `event_condition`. `compile` holds back whatever that statement
 * would vest before this date, or before its cliff if that is later, and releases
 * it then. A condition with no firing keeps its statement held, so it projects
 * nothing.
 */
export interface EventFiring {
  event_id: string;
  date: OCFDate;
}

/** Everything `compile` needs to know about a grant besides its share count. */
export interface VestingRuntime extends RuntimeBase {
  eventFirings?: EventFiring[];
}

// OCF ships types only, so the template schema needs its enums restated as values.
// Each list is pinned both ways: `satisfies` rejects a value OCF doesn't have, and
// the check under it fails to compile if OCF has one the list lacks.
export const PERIOD_TYPE_VALUES = [
  "DAYS",
  "MONTHS",
  "YEARS",
] as const satisfies readonly OCFPeriodType[];

type PeriodTypesCoverOCF =
  OCFPeriodType extends (typeof PERIOD_TYPE_VALUES)[number] ? true : false;
const _periodTypesCoverOCF: PeriodTypesCoverOCF = true;

export const VESTING_DAY_OF_MONTH_VALUES = [
  "VESTING_START_DAY",
  "FIRST_DAY_OF_MONTH",
  "LAST_DAY_OF_MONTH",
  "VESTING_START_DAY_MINUS_ONE",
] as const satisfies readonly OCFVestingDayOfMonthPolicy[];

type PoliciesCoverOCF =
  OCFVestingDayOfMonthPolicy extends (typeof VESTING_DAY_OF_MONTH_VALUES)[number]
    ? true
    : false;
const _policiesCoverOCF: PoliciesCoverOCF = true;
