// Lower a DSL cliff (`VestingNodeExpr`) onto core's storable forms: a time-based
// `OCFVestingScheduleCliff` (the Carta time baseline) and/or an `event_condition` (the event hold).
//
// An event-held cliff (`CLIFF EVENT ipo`, `CLIFF LATER OF(12 months, EVENT ipo)`)
// stores at a different joint than vestlang writes it: the time baseline lands in
// the readable `cliff` field, and the event hold lands in `event_condition` — a
// dated tranche carrying an event condition, Carta's HYBRID model. So lowering a
// `LATER OF` cliff partitions its arms: time/date arms feed the `cliff` field,
// event-referencing arms feed `event_condition`. A single bare `EVENT e` uses its
// real id; any richer event side (multiple events, an offset, a gate) collapses to
// one synthetic event whose recipe is re-resolved on reload.
//
// A pure time cliff lowers to `{ length, period_type, percentage }`:
//   - the duration is measured from the statement anchor to the resolved cliff
//     date, in the statement's period_type when that lands exactly, else in DAYS
//     (always exact, so the lowered cliff reproduces the same date);
//   - the percentage is the proportional pre-cliff share m/N (DSL cliffs are
//     always proportional; non-proportional cliffs arrive only via OCF data).
//
// A top-level `EARLIER OF` splits on its arms. When every arm references an event,
// the whole `EARLIER OF` stores as one synthetic event hold — its recipe re-resolves
// to the earliest live arm on reload — the same joint a `LATER OF` over events uses.
// But an `EARLIER OF` with any pure time/date arm is left whole: that's acceleration,
// a ceiling with no Carta home, so it keeps its existing time-cliff / unresolved
// behaviour and never grows an `event_condition`.

import type {
  Blocker,
  Fraction,
  ResolutionContext,
  ImpossibleBlocker,
  OCFDate,
  PeriodTag,
  VestingNode,
  VestingNodeExpr,
} from "@vestlang/types";
import type {
  OCFVestingScheduleCliff,
  OCFPeriodType,
  VestingDayOfMonth,
} from "@vestlang/types";
import { addPeriod } from "@vestlang/vesting-math";
import { daysBetween, fractionToNumeric, gt } from "@vestlang/utils";
import {
  eventBaseId,
  referencesEvent,
  isGatedNode,
  systemAnchorOffset,
} from "@vestlang/walk";
import { evaluateVestingNodeExpr } from "../interpret/selectors.js";
import { effectiveDayOfMonth } from "../interpret/time.js";
import { pickedDate, isPickedCommitted } from "../interpret/utils.js";
import type { PickReturn } from "../interpret/utils.js";
import {
  isVestingStartPlaceholder,
  type CliffEvaluationContext,
} from "../interpret/vestingNode/vestingBase.js";

// How the event side of a held cliff names its `event_condition`.
//   - `bare`:      a single real `EVENT e`; the template references `e` directly
//                  and the SoR already knows its firing (no sidecar entry).
//   - `synthetic`: anything richer — multiple events, an offset, a gate. lower.ts
//                  mints one `evt:<n>` for it (deduped by rendered recipe) and
//                  stores the rendered `expr` in the sidecar so a reload
//                  re-resolves it (→ max of the event arms, the gated date, …).
type EventSide =
  | { kind: "bare"; eventId: string }
  | { kind: "synthetic"; expr: VestingNodeExpr<"VESTING_START"> };

// A lowered time cliff paired with the exact pre-cliff share `percentage` was
// rendered from. The stored canonical shape can only hold the rendered decimal, so
// the fraction is kept beside it on this eval-time wrapper — the precision guard
// wants the number the decimal came from, and reading it back out of the decimal
// would be guesswork.
interface TimeCliff {
  cliff: OCFVestingScheduleCliff;
  fraction: Fraction;
}

export type LoweredCliff =
  | { state: "NONE" }
  // A resolved time cliff. `cliffDate` is the absolute date lowering already
  // computed for the anchored path (the date the lump folds on) — carried so the
  // precision guard can read it instead of re-deriving it via addPeriod. It is
  // an internal eval-time field only; the stored canonical `OCFVestingScheduleCliff` stays
  // { length, period_type, percentage } and never sees it (nor `cliffFraction`,
  // the exact share the percentage was rendered from). Absent on the
  // deferred (anchor-free) path, which has no concrete date.
  //
  // `blockers` carries a committed top-level EARLIER_OF cliff's still-pending
  // sibling disclosures (e.g. an unfired EVENT arm), stamped `through` the
  // committed floor — the cliff projects identically to a plain resolved one, so
  // there's no distinct COMMITTED state, only this added disclosure. buildTemplate
  // harvests them so a committed floor doesn't read as certain (mirrors the start).
  | {
      state: "RESOLVED";
      cliff: OCFVestingScheduleCliff;
      cliffFraction: Fraction;
      cliffDate?: OCFDate;
      blockers?: Blocker[];
    }
  // An event-held cliff. The grid is held until the event fires; the storable
  // form is the optional time `cliff` (the Carta baseline) plus the `event`
  // hold. In resolution mode the resolved firing rides on `firing` (and the time
  // baseline's date, if any, on `cliffDate`) so the projection can fold at
  // max(cliffDate, firing); the storable (firing-blind) build leaves both unset
  // and projects nothing.
  | {
      state: "EVENT_HELD";
      // The time baseline arm, lowered as an ordinary duration cliff. Absent for a
      // bare `CLIFF EVENT e` (no time side at all).
      cliff?: OCFVestingScheduleCliff;
      // The resolved date of the time baseline (the floor in the max). Present
      // whenever `cliff` is — they come from the same arm.
      cliffDate?: OCFDate;
      event: EventSide;
      // The resolved condition firing (resolution mode, event fired). Undefined
      // when firing-blind or still pending.
      firing?: OCFDate;
      // The disclosures buildTemplate surfaces off the hold. Either the unfired
      // event side's own pending blockers (so the held grid names the REAL
      // underlying events `a`/`b`, never the minted synthetic id — an `evt:<n>`
      // would leak an internal name out to consumers), OR, when the event
      // side committed via an inner `EARLIER OF` that was the unique strict max of
      // the outer `LATER OF`, that inner's assumed-absent event (the materiality-gated
      // disclosure, #473). buildTemplate pushes them whether or not the hold fired;
      // empty for a real firing and for a dominated/tied commit, so the push is a
      // no-op there.
      blockers?: Blocker[];
    }
  // A pending cliff the renderer reproduces without re-resolving. `shape` carries
  // the render variance (only the unresolved renderer branches on it):
  //   - `symbolic`: no placeable grid, so the tranches are start-relative.
  //   - `dated`: the grid is placeable from the resolved start; only the cliff
  //     lump's exact spot is still open.
  | {
      state: "UNRESOLVED";
      blockers: Blocker[];
      shape: { kind: "symbolic" } | { kind: "dated" };
    }
  // A contradictory cliff, parallel to an IMPOSSIBLE start. The source's blockers
  // are already ImpossibleBlocker[], so no cast is needed when it's produced.
  | { state: "IMPOSSIBLE"; blockers: ImpossibleBlocker[] };

// The verdict a BEFORE/AFTER gate forces on a non-event cliff, read off the cliff
// expression's resolution: a violated gate kills it (IMPOSSIBLE), a still-pending
// gate holds it (UNRESOLVED with the gate's blockers), a satisfied gate clears
// (undefined) and the caller proceeds. Only reached for an event-FREE gated cliff
// on the deferred path — an event-referencing gate rides the event_condition path
// instead, where the recipe captures the gate verbatim.
const gateVerdict = (
  res: PickReturn<VestingNode>,
  filter: (b: Blocker[]) => Blocker[] = (b) => b,
):
  | { state: "UNRESOLVED"; blockers: Blocker[]; shape: { kind: "symbolic" } }
  | Extract<LoweredCliff, { state: "IMPOSSIBLE" }>
  | undefined => {
  if (res.type === "IMPOSSIBLE")
    return { state: "IMPOSSIBLE", blockers: res.blockers };
  const pending =
    res.type === "UNRESOLVED"
      ? res.blockers
      : res.meta.type === "UNRESOLVED"
        ? res.meta.blockers
        : undefined;
  return pending === undefined
    ? undefined // gate satisfied — caller proceeds
    : {
        state: "UNRESOLVED",
        blockers: filter(pending),
        shape: { kind: "symbolic" },
      };
};

/** Blockers of a non-resolved pick — mirrors the extraction in resolveStatements
 *  and rehydrate. Used to carry the unfired event side's real-event blockers onto
 *  an EVENT_HELD record (so the hold discloses on the real events, not a synthetic
 *  id). */
const blockersOf = (res: PickReturn<unknown>): Blocker[] => {
  if (res.type === "PICKED") {
    return res.meta.type === "UNRESOLVED" ? res.meta.blockers : [];
  }
  return res.blockers;
};

/** Fold the WHOLE cliff expression through the now-materiality-gated selector and
 *  read the gated disclosures off it: a committed inner `EARLIER OF` that's the
 *  unique strict max of the outer `LATER OF` rides up COMMITTED carrying its
 *  assumed-absent event, while a swamped/tied inner, a dated win, or a real firing
 *  folds RESOLVED with nothing to disclose. Shared by both cliff paths (#473); the
 *  caller passes the ctx its path resolves under — with the start on the anchored
 *  path, without one on the deferred path. */
const committedCliffDisclosures = (
  cliffExpr: VestingNodeExpr<"VESTING_START">,
  ctx: ResolutionContext,
): Blocker[] => {
  const whole = evaluateVestingNodeExpr(cliffExpr, ctx);
  return isPickedCommitted(whole) ? whole.meta.disclosures : [];
};

// Count the grid occurrences whose vesting date falls at or before `cliffDate`,
// on the origin-day grid (see the note on `origin` at `lowerCliff`) — the same
// grid core later partitions the cliff lump on. This is the proportional cliff's
// numerator: a cliff folds whatever the grid has accrued by its date into one
// lump, so zero pre-cliff occurrences means an empty lump, i.e. no cliff at all.
const preCliffCount = (
  cliffDate: OCFDate,
  anchor: OCFDate,
  origin: OCFDate,
  period: number,
  periodType: OCFPeriodType,
  dom: VestingDayOfMonth,
  occurrences: number,
): number => {
  let m = 0;
  for (let i = 1; i <= occurrences; i++) {
    const date = addPeriod(anchor, i * period, periodType, dom, origin);
    if (gt(date, cliffDate)) break;
    m++;
  }
  return m;
};

/**
 * Find (length, period_type) such that `addPeriod(anchor, length, period_type)`
 * === cliffDate: prefer the statement's period_type when the cliff lands on an
 * exact number of those units, else fall back to exact DAYS.
 */
const measureDuration = (
  anchor: OCFDate,
  cliffDate: OCFDate,
  periodType: OCFPeriodType,
  dom: VestingDayOfMonth,
): { length: number; period_type: OCFPeriodType } => {
  // Bounded probe in the statement's unit (cap well above any real schedule).
  for (let k = 1; k <= 1200; k++) {
    const d = addPeriod(anchor, k, periodType, dom);
    if (d === cliffDate) return { length: k, period_type: periodType };
    if (gt(d, cliffDate)) break;
  }
  return { length: daysBetween(anchor, cliffDate), period_type: "DAYS" };
};

// Build the `{ length, period_type, percentage }` time cliff for a resolved date,
// or undefined when that date has no effect (at/before the start, or before the
// first installment). Shared by the bare time cliff and the time arm of a held
// `LATER OF` — both want the identical baseline.
const timeCliffAt = (
  cliffDate: OCFDate,
  anchor: OCFDate,
  origin: OCFDate,
  periodType: OCFPeriodType,
  period: number,
  occurrences: number,
  dom: VestingDayOfMonth,
): TimeCliff | undefined => {
  if (!gt(cliffDate, anchor)) return undefined;
  const m = preCliffCount(
    cliffDate,
    anchor,
    origin,
    period,
    periodType,
    dom,
    occurrences,
  );
  if (m === 0) return undefined;
  const { length, period_type } = measureDuration(
    anchor,
    cliffDate,
    periodType,
    dom,
  );
  const fraction: Fraction = { numerator: m, denominator: occurrences };
  return {
    cliff: { length, period_type, percentage: fractionToNumeric(fraction) },
    fraction,
  };
};

// A `LATER OF`'s arms, or undefined when `expr` isn't one. The cliff decomposition
// only opens a top-level `LATER OF`; an `EARLIER OF` is left whole — an all-event one
// rides through as a single synthetic event side, a time/date-armed one keeps its
// plain time-cliff lowering.
const laterOfArms = (
  expr: VestingNodeExpr<"VESTING_START">,
): VestingNodeExpr<"VESTING_START">[] | undefined =>
  expr.type === "NODE_LATER_OF" ? [...expr.items] : undefined;

// Does this cliff lower to an `event_condition`? Yes for an event-referencing leaf,
// a top-level `LATER OF` (a hold, or a time baseline + a hold), or a top-level
// `EARLIER OF` whose arms ALL reference an event — the whole `EARLIER OF` then
// stores as one synthetic event whose recipe re-resolves to the earliest live arm
// on reload. That per-arm `referencesEvent` test is exactly the one the `LATER OF`
// partition uses to split its arms. NOT for an `EARLIER OF` with any pure time/date
// arm: that's acceleration — a ceiling with no Carta home — so it keeps its plain
// time-cliff lowering and never grows an event hold. A non-event cliff is no,
// trivially.
const decomposesToEventCondition = (
  expr: VestingNodeExpr<"VESTING_START">,
): boolean =>
  expr.type === "NODE_EARLIER_OF"
    ? expr.items.every((arm) => referencesEvent(arm))
    : referencesEvent(expr);

// Wrap one or more arms back into a single expression: a lone arm stands on its
// own, several become a `LATER OF` (max of them). Used to rebuild the time side
// and the event side as standalone expressions the rest of the lowering resolves.
const joinLaterOf = (
  arms: VestingNodeExpr<"VESTING_START">[],
): VestingNodeExpr<"VESTING_START"> =>
  arms.length === 1
    ? arms[0]
    : {
        type: "NODE_LATER_OF",
        items: arms as [
          VestingNodeExpr<"VESTING_START">,
          VestingNodeExpr<"VESTING_START">,
          ...VestingNodeExpr<"VESTING_START">[],
        ],
      };

// The event side of a held cliff, classified for `event_condition`. A single bare
// `EVENT e` (leaf node, no offsets, no gate) keeps its real id; anything richer —
// more than one event arm, an offset, or a gate — collapses to one synthetic
// recipe that re-resolves to the max/gated date on reload.
const classifyEventSide = (
  eventArms: VestingNodeExpr<"VESTING_START">[],
): EventSide => {
  if (eventArms.length === 1) {
    const only = eventArms[0];
    const bareId = eventBaseId(only);
    // Bare = a leaf EVENT node (eventBaseId is non-undefined only there) with no
    // offsets and no gate. The `type === "NODE"` re-check lets TS read
    // `offsets`/`condition` — eventBaseId already guarantees it, but doesn't carry
    // the narrowing out.
    if (
      bareId !== undefined &&
      only.type === "NODE" &&
      !isGatedNode(only) &&
      only.offsets.length === 0
    ) {
      return { kind: "bare", eventId: bareId };
    }
  }
  return { kind: "synthetic", expr: joinLaterOf(eventArms) };
};

// The context a statement's cliff resolves under: the grant's, with the day-of-month
// policy narrowed to the one that applies to this statement, and the statement's own
// start where it's known, so that a `vestingStart`-relative arm ("+12 months") resolves.
const cliffContext = (
  ctx: ResolutionContext,
  periodType: PeriodTag,
  vestingStart?: OCFDate,
): CliffEvaluationContext => ({
  ...ctx,
  vesting_day_of_month: effectiveDayOfMonth(
    ctx.vesting_day_of_month,
    periodType,
  ),
  ...(vestingStart !== undefined ? { vestingStart } : {}),
});

// `origin` is the date the whole chain started from, used only to count how many
// grid occurrences fall on/before the cliff. Every MONTHS segment grids on the
// origin's day-of-month — the grant's one vesting day — not on the handoff its
// anchor landed on (mid-month off a DAYS run, or clamped onto a short month like
// Feb 28 off a Jan 31 head). So the count has to be taken against that same grid,
// the one core later partitions the lump on. It defaults to `anchor`, so a head or
// any non-chained statement (its own origin) is unaffected. The cliff *date* below
// is left origin-blind on purpose: a cliff is a fixed duration from this segment's
// anchor, so it lands wherever that duration puts it regardless of which day the
// grid anchors to.
export const lowerCliff = (
  cliffExpr: VestingNodeExpr<"VESTING_START"> | undefined,
  anchor: OCFDate,
  periodType: PeriodTag,
  period: number,
  occurrences: number,
  ctx: ResolutionContext,
  origin: OCFDate = anchor,
): LoweredCliff => {
  if (!cliffExpr) return { state: "NONE" };

  // Both the event-cliff decomposition and the time-based lowering read resolutions
  // taken under this context.
  const cliffCtx = cliffContext(ctx, periodType, anchor);

  // An event-referencing cliff decomposes into a time baseline + an event hold.
  // `referencesEvent` descends, so it sees an event hiding in a LATER OF arm or a
  // gate reference (the leaf-only `eventBaseId` never would). A top-level EARLIER OF
  // decomposes only when every arm references an event (→ one synthetic event side);
  // one with any pure time/date arm is excluded — acceleration, no Carta home — so it
  // keeps its existing time-cliff/commit behaviour.
  if (decomposesToEventCondition(cliffExpr)) {
    return lowerEventCliff(
      cliffExpr,
      anchor,
      origin,
      periodType,
      period,
      occurrences,
      cliffCtx,
    );
  }

  // A non-event cliff. A violated gate (or any contradictory cliff) is dead.
  const res = evaluateVestingNodeExpr(cliffExpr, cliffCtx);
  if (res.type === "IMPOSSIBLE")
    return { state: "IMPOSSIBLE", blockers: res.blockers };

  // A cliff date is known when the expression fully resolves OR an EARLIER_OF cliff
  // committed to its floor (`pickedDate` covers both). The event branch above took
  // every event-referencing cliff except a time/date-armed EARLIER_OF (excluded
  // there), so what reaches here is a plain date/duration cliff or that EARLIER_OF —
  // never a partial LATER_OF still holding on an unfired event arm.
  const cliffDate = pickedDate(res);
  if (!cliffDate) {
    return {
      state: "UNRESOLVED",
      blockers: res.type === "UNRESOLVED" ? res.blockers : [],
      shape: { kind: "dated" },
    };
  }

  const dom = cliffCtx.vesting_day_of_month;
  const cliff = timeCliffAt(
    cliffDate,
    anchor,
    origin,
    periodType,
    period,
    occurrences,
    dom,
  );
  // A committed top-level EARLIER_OF cliff carries its unfired siblings' pending
  // disclosures (`res.meta.disclosures`, stamped through the floor) — carry them
  // verbatim so the committed floor doesn't read as certain. A plain resolved pick
  // has none; the field is then omitted. No lump (NONE) means no floor to disclose.
  const disclosures = isPickedCommitted(res) ? res.meta.disclosures : [];

  // Carry the absolute cliff date the precision guard's leading test reads (so it
  // never re-derives it), and the exact share its percentage was rendered from.
  // Internal only — neither reaches the stored OCFVestingScheduleCliff.
  return cliff
    ? {
        state: "RESOLVED",
        cliff: cliff.cliff,
        cliffFraction: cliff.fraction,
        cliffDate,
        ...(disclosures.length > 0 ? { blockers: disclosures } : {}),
      }
    : { state: "NONE" };
};

// Lower an event-referencing cliff to a time baseline + an `event_condition`. The
// anchored path: there's a concrete `anchor`, so the time baseline (if any) can be
// dated and the event side resolved against the world.
const lowerEventCliff = (
  cliffExpr: VestingNodeExpr<"VESTING_START">,
  anchor: OCFDate,
  origin: OCFDate,
  periodType: OCFPeriodType,
  period: number,
  occurrences: number,
  cliffCtx: CliffEvaluationContext,
): LoweredCliff => {
  const dom = cliffCtx.vesting_day_of_month;
  const arms = laterOfArms(cliffExpr);

  // Partition a top-level LATER OF into event-referencing arms and time/date arms.
  // A bare event cliff (or a gated/offset single event) isn't a LATER OF, so it's
  // the whole expression as the single event arm with no time side.
  const eventArms = arms ? arms.filter((a) => referencesEvent(a)) : [cliffExpr];
  const timeArms = arms ? arms.filter((a) => !referencesEvent(a)) : [];

  // The time baseline: lower the time arms as their own cliff (max of them). Its
  // resolved date is the floor in the eventual max(cliffDate, firing).
  let cliff: OCFVestingScheduleCliff | undefined;
  let cliffDate: OCFDate | undefined;
  if (timeArms.length > 0) {
    const timeRes = evaluateVestingNodeExpr(joinLaterOf(timeArms), cliffCtx);
    const d = pickedDate(timeRes);
    if (d !== undefined) {
      // The baseline's exact fraction is dropped here: an EVENT_HELD lump is sized
      // from grid accrual at the firing, never from this stored decimal, so nothing
      // downstream compares the two.
      cliff = timeCliffAt(
        d,
        anchor,
        origin,
        periodType,
        period,
        occurrences,
        dom,
      )?.cliff;
      // Keep the date as the fold floor even if it has no lump effect (the firing
      // may still land after it); only drop it when there's a real cliff to store.
      if (cliff) cliffDate = d;
    }
  }

  const event = classifyEventSide(eventArms);

  // Resolve the event side to learn its firing (resolution mode) or its deadness.
  // The gate (if any) is captured verbatim in the recipe, but its verdict still
  // decides the resolution reading: a violated gate is dead, a pending one holds,
  // a satisfied + fired one folds. Resolved here against the same context so a
  // `vestingStart`-relative gate reference (rare) lines up.
  const eventRes = evaluateVestingNodeExpr(joinLaterOf(eventArms), cliffCtx);

  // A violated gate (the event fired outside its window) kills the cliff: dead, not
  // held. Mirrors the start path, where a contradictory anchor is IMPOSSIBLE.
  if (eventRes.type === "IMPOSSIBLE")
    return { state: "IMPOSSIBLE", blockers: eventRes.blockers };

  // Fired (and any gate satisfied) → the firing date; else the hold stands with no
  // firing. `pickedDate` covers a resolved bare event and a fully-resolved LATER OF
  // over events; a partial/unresolved one leaves `firing` undefined.
  const firing = pickedDate(eventRes);

  // What buildTemplate discloses off the hold:
  //   - genuinely pending event side (no firing) → its own real-event blockers, so
  //     the held grid names `a`/`b`, never the minted `evt:<n>`;
  //   - a committed inner that won the fold (firing defined via its floor) → the
  //     gated disclosures off the whole-expression fold (the inner's assumed-absent
  //     `e`);
  //   - a real firing, or a dominated/tied commit → the gated fold didn't commit, so
  //     nothing is disclosed (a fired event is no absence assumption; a swamped floor
  //     can't move the answer).
  const blockers =
    firing === undefined
      ? blockersOf(eventRes)
      : committedCliffDisclosures(cliffExpr, cliffCtx);

  return {
    state: "EVENT_HELD",
    ...(cliff ? { cliff } : {}),
    ...(cliffDate ? { cliffDate } : {}),
    event,
    ...(firing ? { firing } : {}),
    ...(blockers.length > 0 ? { blockers } : {}),
  };
};

/**
 * Lower a cliff for a *deferred* start — a pending atomic event, a synthetic
 * combinator event, or a THEN tail whose chain head is still pending — where
 * there is no concrete anchor date to resolve against.
 *
 * A `vestingStart`-relative duration cliff in the grid's own unit is derivable
 * anchor-free: `length`/`period_type` are the offset itself, and the pre-cliff
 * share is `floor(cliffLength / step) / occurrences` — independent of when the
 * event eventually fires (a 12-month cliff on a 1-month/48 grid is always
 * 12/48 = 25%). Core's compile then applies it at the start date, reproducing
 * exactly what the already-fired anchored path yields.
 *
 * An event-referencing cliff still decomposes into a time baseline (any such
 * anchor-free duration arm) + an `event_condition`. On this path the start itself
 * is pending, so the event side is firing-blind — the condition holds and the
 * compiler sequences the start-hold then the cliff-hold (Decision 7). Everything
 * else (a cross-unit duration) stays UNRESOLVED until the firing date arrives.
 */
export const lowerDeferredCliff = (
  cliffExpr: VestingNodeExpr<"VESTING_START"> | undefined,
  periodType: PeriodTag,
  period: number,
  occurrences: number,
  ctx: ResolutionContext,
): LoweredCliff => {
  if (!cliffExpr) return { state: "NONE" };

  const cliffCtx = cliffContext(ctx, periodType);

  // An event-referencing cliff on a deferred start: decompose into a relative time
  // baseline (this path expresses a `vestingStart + duration` cliff anchor-free)
  // plus the `event_condition`. The event side is firing-blind here — the start is
  // pending, so the firing can't be placed; the hold stands with no firing. An
  // all-event EARLIER OF decomposes here too (one synthetic event side); one with any
  // pure time/date arm is excluded (acceleration), same as the anchored path.
  if (decomposesToEventCondition(cliffExpr)) {
    const arms = laterOfArms(cliffExpr);
    const eventArms = arms
      ? arms.filter((a) => referencesEvent(a))
      : [cliffExpr];
    const timeArms = arms ? arms.filter((a) => !referencesEvent(a)) : [];

    // The time baseline, anchor-free: only a bare `vestingStart + duration` arm in
    // the grid's own unit is derivable. A cross-unit or richer time arm can't be
    // placed without the start, so it simply contributes no stored baseline (the
    // condition still holds the whole grid).
    let cliff: OCFVestingScheduleCliff | undefined;
    if (timeArms.length === 1) {
      const rel = relativeDurationCliff(
        timeArms[0],
        periodType,
        period,
        occurrences,
      );
      if (rel) cliff = rel.cliff;
    }

    // The event side is firing-blind here (the start itself is pending), so the
    // hold always stands. Resolve the event arms to carry their real-event blockers —
    // the hold then discloses on the underlying events, not the minted synthetic id.
    // Separately, harvest the whole-expression fold's gated disclosures: a committed
    // inner `EARLIER OF` that's the unique strict max of the outer `LATER OF` rides up
    // with its assumed-absent event, which `blockersOf(eventRes)` alone misses (it
    // returns `[]` for a committed pick). The two never double-count: a committed
    // event side has no `blockersOf` to give, and a pending event side leaves the
    // whole fold partial so the gated harvest is empty. A `vestingStart`-relative time
    // arm can't resolve here, so the fold stays partial and domination is left
    // undecided (silent, by design — N3). Drop any vestingStart placeholder: that
    // pending-ness is the start's, not the cliff's.
    const eventRes = evaluateVestingNodeExpr(joinLaterOf(eventArms), cliffCtx);
    const blockers = [
      ...blockersOf(eventRes),
      ...committedCliffDisclosures(cliffExpr, cliffCtx),
    ].filter((b) => !isVestingStartPlaceholder(b));

    return {
      state: "EVENT_HELD",
      ...(cliff ? { cliff } : {}),
      event: classifyEventSide(eventArms),
      ...(blockers.length > 0 ? { blockers } : {}),
    };
  }

  const rel = relativeDurationCliff(cliffExpr, periodType, period, occurrences);
  if (rel)
    return { state: "RESOLVED", cliff: rel.cliff, cliffFraction: rel.fraction };
  if (rel === null) return { state: "NONE" };

  // A non-event, non-derivable cliff. A gated one surfaces its gate's verdict (so a
  // real condition the grant depends on is disclosed even while the start is
  // pending), dropping the vestingStart placeholder — that pending-ness is the
  // start's, reported on the start, not doubled onto the cliff. An ungated one (a
  // cross-unit duration) simply stays unresolved until the firing date arrives.
  //
  // Whether gated-and-satisfied or ungated, a top-level `EARLIER OF` with a pure
  // date/duration arm (e.g. `EARLIER OF (DATE d, EVENT e)`) reaches here — a mixed
  // EARLIER OF is acceleration, so it never decomposes to an event_condition, and a
  // combinator has no derivable relative duration. Its DATE arm still folds to a
  // committed floor with `e` as a pending sibling, so harvest that floor (mirroring the
  // anchored path) so it doesn't read as certain, dropping any vestingStart placeholder
  // (the start's pending-ness, not the cliff's). A cliff with no committed floor yields
  // an empty harvest and stays silent. The gated branch already folded the expression
  // to check its gate, so read the floor off that fold rather than repeating it.
  let disclosures: Blocker[];
  if (isGatedNode(cliffExpr)) {
    const res = evaluateVestingNodeExpr(cliffExpr, cliffCtx);
    const gate = gateVerdict(res, (bs) =>
      bs.filter((b) => !isVestingStartPlaceholder(b)),
    );
    if (gate) return gate;
    disclosures = isPickedCommitted(res) ? res.meta.disclosures : [];
  } else {
    disclosures = committedCliffDisclosures(cliffExpr, cliffCtx);
  }
  const blockers = disclosures.filter((b) => !isVestingStartPlaceholder(b));
  return { state: "UNRESOLVED", blockers, shape: { kind: "symbolic" } };
};

// A bare `vestingStart + duration` cliff in the grid's own unit, lowered
// anchor-free. Returns the OCFVestingScheduleCliff, `null` when the duration has no effect (zero
// length, or fewer than one step), or `undefined` when the shape isn't derivable
// without the firing (a cross-unit duration, an offset/gate the shape-match
// excludes). The shared shape-match already excludes MINUS and richer shapes.
const relativeDurationCliff = (
  expr: VestingNodeExpr<"VESTING_START">,
  periodType: OCFPeriodType,
  period: number,
  occurrences: number,
): TimeCliff | null | undefined => {
  const off = systemAnchorOffset(expr, "VESTING_START");
  if (!off || off.unit !== periodType) return undefined;
  if (off.value <= 0) return null;
  const m = Math.min(Math.floor(off.value / period), occurrences);
  if (m === 0) return null;
  const fraction: Fraction = { numerator: m, denominator: occurrences };
  return {
    cliff: {
      length: off.value,
      // `off.unit` is a PeriodTag (DAYS/MONTHS); period_type is an OCFPeriodType
      // (DAYS/MONTHS/YEARS). The assignment widens without a cast because YEARS
      // can't occur here — vestlang source never emits a YEARS duration.
      period_type: off.unit,
      percentage: fractionToNumeric(fraction),
    },
    fraction,
  };
};
