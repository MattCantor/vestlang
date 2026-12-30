// Static empty-window analysis for a gate's BEFORE/AFTER date constraints.
//
// A gate combines BEFORE/AFTER comparisons against fixed dates. Each one cuts the
// number line on one side; an AND intersects the cuts, an OR unions them. When the
// result admits no date at all, the gate can never be satisfied — no firing of any
// referenced event, on any date, lands in an empty window. This module computes
// that satisfiable set, so a caller can ask `isEmptySatisfiableSet(condition)`.
//
// It reads only the gate's *statically datable* anchors (plain fixed DATEs).
// Anything it can't date — an event base, an offset date, a gated anchor —
// contributes the full line `[{}]`, so the analysis can only ever *under*-report:
// it never calls a still-satisfiable gate empty. Two consumers share it: the linter
// (which reports the empty window as an error) and the evaluator (which classifies
// the gated node impossible).

import type { Condition, OCFDate, VestingNode } from "@vestlang/types";
import { addPeriod } from "@vestlang/vesting-math";
import { assertNever, lt } from "@vestlang/utils";
import { satisfiesRelation } from "./relation.js";

interface Bound {
  date: OCFDate;
  strict: boolean;
}

// One contiguous date range: an inclusive-or-strict lower and/or upper edge.
// A missing side is unbounded in that direction. (Half-line when one side is
// absent, both-bounded when neither is, the full line when both are.)
export interface Window {
  lower?: Bound;
  upper?: Bound;
}

// A condition's satisfiable dates as a union of disjoint ranges, kept sorted by
// lower edge (earliest first). The empty array means *no* date satisfies the
// condition; a one-element [{}] is the full line. Intersection (AND) and union
// (OR) both preserve the sorted-disjoint invariant, so the set stays linear in
// the atom count rather than exploding into the DNF cross-product.
type IntervalSet = Window[];

// A node is statically datable only when it's a plain fixed DATE — no offsets
// (month offsets resolve through a runtime day-of-month policy, so they aren't
// datable without committing to a policy this analysis doesn't own) and no
// condition of its own (a gated anchor isn't a fixed point either).
const staticDate = (n: VestingNode): OCFDate | undefined =>
  n.base.type === "DATE" && n.offsets.length === 0 && n.condition === undefined
    ? n.base.value
    : undefined;

// Lower-edge order: the *later* date is the tighter (higher) lower bound, and on
// a tie the strict edge ranks above the inclusive one — it starts the day after.
// Returns negative when `a` is the looser (earlier-starting) bound. Plain string
// `<`/`>` is calendar order on ISO YYYY-MM-DD.
const compareLower = (a: Bound, b: Bound): number =>
  a.date !== b.date
    ? a.date < b.date
      ? -1
      : 1
    : Number(a.strict) - Number(b.strict);

// Upper-edge order: the *earlier* date is the tighter (lower) upper bound, strict
// again ranking tighter on a tie. Returns negative when `a` is the looser
// (later-ending) bound.
const compareUpper = (a: Bound, b: Bound): number =>
  a.date !== b.date
    ? a.date < b.date
      ? 1
      : -1
    : Number(a.strict) - Number(b.strict);

// Tighten `a` against `b`: keep the higher lower edge and the lower upper edge.
// Used for the running merge in the sweep, where every conjunct narrows a single
// window.
export const intersect = (a: Window, b: Window): Window => {
  const lower =
    a.lower && b.lower
      ? compareLower(a.lower, b.lower) >= 0
        ? a.lower
        : b.lower
      : (a.lower ?? b.lower);
  const upper =
    a.upper && b.upper
      ? compareUpper(a.upper, b.upper) >= 0
        ? a.upper
        : b.upper
      : (a.upper ?? b.upper);
  return { lower, upper };
};

// Exact at day granularity. A both-bounded window is empty when not even its
// earliest candidate day satisfies the upper bound: the witness is the lower
// edge's date (or the day after it, if the lower edge is strict and so excludes
// its own date), and we ask whether that day still falls within the upper bound
// via the same per-edge rule the evaluator uses. So equal non-strict bounds hold
// a one-day window (fine); a strict edge eats its boundary day and equal-or-
// adjacent bounds collapse to nothing. A half-line (one edge missing) is never
// empty.
const isEmpty = (w: Window): boolean => {
  if (w.lower === undefined || w.upper === undefined) return false;
  // A strict lower edge that already sits at or past the upper edge leaves no
  // admissible day — settle that by comparison before stepping, which also keeps
  // the witness below from stepping a last-representable-day lower edge off the
  // end of the date range.
  if (w.lower.strict && !lt(w.lower.date, w.upper.date)) return true;
  const witness = w.lower.strict
    ? addPeriod(w.lower.date, 1, "DAYS")
    : w.lower.date;
  return !satisfiesRelation("BEFORE", w.upper.strict, witness, w.upper.date);
};

// Does a single window admit any date? The inverse of `isEmpty` — pulled out so
// the sweep and union read declaratively.
export const nonEmpty = (w: Window): boolean => !isEmpty(w);

// Sort an interval list by lower edge, then collapse overlapping or touching
// ranges into one. "Touching" is strictness-aware: `(.., d] ∪ [d, ..)` covers
// the shared day `d` and merges, but `(.., d) ∪ (d, ..)` leaves a hole at `d`
// and stays two intervals. The day-granularity rule lives in `isEmpty`: the gap
// between a left range's upper and a right range's lower closes exactly when
// their intersection would *not* be empty.
const union = (a: IntervalSet, b: IntervalSet): IntervalSet => {
  const sorted = [...a, ...b].sort((x, y) => {
    // Unbounded-below sorts first; otherwise by lower edge.
    if (!x.lower) return y.lower ? -1 : 0;
    if (!y.lower) return 1;
    return compareLower(x.lower, y.lower);
  });

  const merged: Window[] = [];
  for (const w of sorted) {
    const last = merged[merged.length - 1];
    // The two ranges leave a hole only when an inclusive-or-strict gap sits
    // between them: `last.upper` strictly precedes `w.lower` with no shared day.
    // `intersect`-then-`isEmpty` on the boundary captures exactly that — if the
    // overlap of [.., last.upper] and [w.lower, ..] is non-empty, they touch.
    if (last && (!last.upper || !w.lower || touches(last.upper, w.lower))) {
      // Extend `last` to the looser upper edge (an unbounded upper swallows the
      // rest). The lower edge is already the earlier one by sort order.
      last.upper =
        last.upper && w.upper
          ? compareUpper(last.upper, w.upper) <= 0
            ? last.upper
            : w.upper
          : undefined;
    } else {
      merged.push({ ...w });
    }
  }
  return merged;
};

// Two adjacent ranges touch when a single window spanning [.., upper] and
// [lower, ..] would still admit a date — i.e. the upper edge reaches the lower
// edge under the same day-granularity rule the rest of the file uses.
const touches = (upper: Bound, lower: Bound): boolean =>
  nonEmpty({ lower, upper });

// Intersect two sorted-disjoint sets with a single linear sweep: walk both with
// one pointer each, emit the overlap of the current pair, then advance whichever
// range ends first (it can't overlap anything later). Output is sorted-disjoint
// and bounded by m + n − 1 — no cross-product, so an AND of disjoint-arm ORs
// stays linear instead of doubling per conjunct.
const intersectSets = (a: IntervalSet, b: IntervalSet): IntervalSet => {
  const out: Window[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) {
    const overlap = intersect(a[i], b[j]);
    if (nonEmpty(overlap)) out.push(overlap);

    // Advance the range whose upper edge comes first; it cannot meet any later
    // range in the other set. An unbounded upper never ends first.
    const au = a[i].upper;
    const bu = b[j].upper;
    if (!au) {
      j++;
    } else if (!bu) {
      i++;
    } else if (compareUpper(au, bu) >= 0) {
      // `a[i]` ends no later than `b[j]` (tighter or equal upper) — retire it.
      i++;
    } else {
      j++;
    }
  }
  return out;
};

// Map a condition to its satisfiable set. The per-edge strictness rule (bare
// AFTER/BEFORE are non-strict, >=/<=; STRICTLY makes them strict, >/<) is
// `satisfiesRelation`, the same function the evaluator decides a proviso with —
// see `isEmpty`, where it does the emptiness check. AND intersects, OR unions; an
// anchor we can't statically date contributes the full line `[{}]`, which keeps
// the analysis sound: it can only under-report, never false-positive on something
// still satisfiable.
export const satisfiableSet = (c: Condition): IntervalSet => {
  switch (c.type) {
    case "ATOM": {
      const { constraint } = c;
      const date = staticDate(constraint.base);
      if (date === undefined) return [{}];
      const bound: Bound = { date, strict: constraint.strict };
      return constraint.type === "AFTER"
        ? [{ lower: bound }]
        : [{ upper: bound }];
    }
    case "AND":
      return c.items.reduce<IntervalSet>(
        (acc, item) => intersectSets(acc, satisfiableSet(item)),
        [{}],
      );
    case "OR":
      return c.items.reduce<IntervalSet>(
        (acc, item) => union(acc, satisfiableSet(item)),
        [],
      );
    default:
      return assertNever(c);
  }
};

// The headline question: does this gate's date window admit no date at all? An
// empty satisfiable set means every alternative pins the date to nothing, so the
// gate is a static contradiction. Both consumers route off this.
export const isEmptySatisfiableSet = (c: Condition): boolean =>
  satisfiableSet(c).length === 0;
