// The canonical interchange as vestlang's packages name it. The interchange types
// *are* the OCF v2 vesting shape, re-exported below, so OCF/Carta data flows
// straight in with no adaptation, and the snake_case wire fields (`period_type`,
// `event_id`) are OCF's own declarations rather than a parallel copy that could
// drift.
//
// The runtime a template is compiled against is the compiler's input, so
// `@vestlang/core` declares it. What this file adds is the stored form of that
// runtime, the list of its field names, and the period units as a runtime list.

import type { RuntimeBase } from "@vestlang/core";
import type { OCFPeriodType } from "@open-captable/ocf-types";

// The interchange types:
//   - OCFPeriodType             the DAYS/MONTHS/YEARS unit (includes YEARS, unlike
//                               the DSL's own PeriodTag, which writes a year as 12
//                               months);
//   - OCFVestingScheduleSegment a statement's time grid (occurrences/period/
//                               period_type, an optional cliff, and the optional
//                               vesting_day_of_month policy);
//   - OCFVestingScheduleCliff   a duration cliff carved out of that grid;
//   - OCFVestingTermsV2         the template: an id, the `VESTING_TERMS` object_type
//                               tag, and an ordered statement list;
//   - OCFVesting                one projected tranche, a date and a decimal-string
//                               amount: what `compile` emits.
export type {
  OCFPeriodType,
  OCFVesting,
  OCFVestingScheduleSegment,
  OCFVestingScheduleCliff,
  OCFVestingTermsV2,
} from "@open-captable/ocf-types";

// The period units as a runtime list, for the tools' description of a stored
// template, which needs values rather than a type. Pinned to OCF both ways:
// `satisfies` rejects a value OCF doesn't have, and the check below fails if OCF
// adds one this list lacks.
export const PERIOD_TYPE_VALUES = [
  "DAYS",
  "MONTHS",
  "YEARS",
] as const satisfies readonly OCFPeriodType[];

type PeriodValuesCoverOCF =
  OCFPeriodType extends (typeof PERIOD_TYPE_VALUES)[number] ? true : false;
const _periodValuesCoverOCF: PeriodValuesCoverOCF = true;

// The single source of truth for the `RuntimeBase` field names. The downstream
// sites that re-list these — the `toStoredTerms` projection, the producer in
// lower.ts, the MCP wire validator — all derive from this set, so a new field
// can't be silently dropped on the way to storage (#417/#422).
//
// Object-keyed, not an array, on purpose: only `satisfies Record<keyof
// RuntimeBase, true>` forces the set to name *every* key (a missing one is a
// compile error). An array `satisfies readonly (keyof RuntimeBase)[]` would catch
// a stray key but happily accept a subset, so it could never catch a dropped one.
export const RUNTIME_BASE_KEYS = {
  startDate: true,
  grantDate: true,
  vestingDayOfMonth: true,
} satisfies Record<keyof RuntimeBase, true>;

// What a *stored* artifact's runtime holds. A persisted artifact is firing-
// invariant by construction (the interchange is firing-blind), so it can carry no
// witnesses — and `eventFirings?: never` makes that unrepresentable at the type
// level, not merely an empty array a future edit could populate. Witnesses are
// re-derived from the world on every reload (see resolve/rehydrate.ts), never
// baked in.
export interface StoredTerms extends RuntimeBase {
  eventFirings?: never;
}
