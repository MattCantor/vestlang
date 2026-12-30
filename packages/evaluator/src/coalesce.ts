// Row merging for display: the per-clause grant-date tranche, and the
// one-tranche-per-date projection stream. Share allocation never comes through
// here; these only sum integers the allocator has already settled.

import type {
  Installment,
  OCFDate,
  ResolvedInstallment,
  ScheduledFold,
} from "@vestlang/types";
import { eq, gt, lt } from "@vestlang/utils";

// A row in the display-coalescing pass: a date and the integer it carries, plus
// the provenance keys the merged order sorts on. The keys are optional so the
// rollup can hand in already-coalesced installments (which no longer carry them)
// and fall back to a stable date sort. `scheduled` is the pre-fold partition the
// row carries INTO the merge: where its shares would have vested before the
// grant-date fold moved them. A per-statement folded line forwards its whole
// list, a singleton elsewhere; absent on a row with nothing to preserve.
export interface CoalesceRow {
  date: OCFDate;
  amount: number;
  statementOrder?: number;
  occurrence?: number;
  scheduled?: ScheduledFold[];
}

// The order display rows are merged and listed in: by date, then statement order,
// then occurrence (so a cliff lump, occurrence 0, leads its day). The allocator in
// `@vestlang/vesting-math` sorts its events by its own copy of this rule, and the two
// must agree, or the rows would be shown in a different order from the one their
// shares were allocated in. A missing key counts as 0.
const byDateOrderOccurrence = (a: CoalesceRow, b: CoalesceRow): number => {
  if (a.date !== b.date) return lt(a.date, b.date) ? -1 : 1;
  const order = (a.statementOrder ?? 0) - (b.statementOrder ?? 0);
  if (order !== 0) return order;
  return (a.occurrence ?? 0) - (b.occurrence ?? 0);
};

/**
 * Collapse a clause's already-relocated rows into the per-clause DISPLAY shape:
 * the rows landing on `grantDate` sum into one leading grant-date tranche, every
 * other row passes through on its own date. This is NOT `foldToGrantDate` — the
 * carrier rows are already AT `grantDate` (each was relocated on its own, so it
 * still knows the date it was scheduled for), and `foldToGrantDate` only
 * aggregates rows strictly before the anchor, so over relocated rows it would be
 * an identity and leave several grant-date tranches. Here the merge is explicit.
 *
 * Rows sort by `(date, statementOrder, occurrence)` — the same tiebreak the
 * allocator uses — so a THEN chain's segments merge in the order they'd allocate.
 * A missing `grantDate` (no grant-date fold in play) just returns the rows
 * date-ordered.
 *
 * The merged grant-date tranche also carries `scheduled`: the pre-fold
 * partition of every row that landed on the grant date, globally date-ascending by
 * `scheduledDate`. It is emitted ONLY when at least one of those positions sits
 * strictly before the grant date (something was genuinely pulled forward); a tranche
 * built only of native grant-date rows, and the `grantDate === undefined` path, omit
 * the `scheduled` key entirely.
 */
export function coalesceAtGrantDate(
  rows: CoalesceRow[],
  grantDate: OCFDate | undefined,
): { date: OCFDate; amount: number; scheduled?: ScheduledFold[] }[] {
  const sorted = [...rows].sort(byDateOrderOccurrence);
  if (grantDate === undefined)
    return sorted.map((r) => ({ date: r.date, amount: r.amount }));

  // The rows are relocated, so none sit before `grantDate`: the grant-date rows
  // are the contiguous front of the sorted run, summed into one tranche.
  let grantSum = 0;
  let sawGrant = false;
  const grantFolds: ScheduledFold[] = [];
  const out: { date: OCFDate; amount: number; scheduled?: ScheduledFold[] }[] =
    [];
  for (const r of sorted) {
    if (eq(r.date, grantDate)) {
      grantSum += r.amount;
      sawGrant = true;
      // A row carries its own pre-fold list (a per-statement folded line forwards
      // it); a row without one is a native grant-date share, a singleton at its
      // own date.
      grantFolds.push(
        ...(r.scheduled ?? [{ scheduledDate: r.date, amount: r.amount }]),
      );
    } else {
      out.push({ date: r.date, amount: r.amount });
    }
  }
  if (sawGrant) {
    // The rows fed in pre-sorted by (date, statementOrder, occurrence) and each
    // row's own sublist is already scheduledDate-ascending, so this stable sort by
    // scheduledDate makes the concatenation globally ascending while a tie keeps
    // the statementOrder/occurrence order.
    grantFolds.sort((a, b) =>
      lt(a.scheduledDate, b.scheduledDate)
        ? -1
        : gt(a.scheduledDate, b.scheduledDate)
          ? 1
          : 0,
    );
    const pulledForward = grantFolds.some((s) =>
      lt(s.scheduledDate, grantDate),
    );
    out.unshift(
      pulledForward
        ? { date: grantDate, amount: grantSum, scheduled: grantFolds }
        : { date: grantDate, amount: grantSum },
    );
  }
  return out;
}

/**
 * Collapse a projection stream to one RESOLVED tranche per calendar date. Each
 * RESOLVED installment merges — summing `amount` — into the first-seen entry of
 * its date; later same-date duplicates drop out. UNRESOLVED / IMPOSSIBLE rows
 * carry a symbolic or absent position rather than a calendar date, so they pass
 * through untouched, keeping their original slot relative to the rows around them.
 * The merge only sums integers that are already there, so the stream total is
 * unchanged (an over-allocating stream still over-allocates by the same amount).
 *
 * Where two statements land installments on the same date — overlapping PLUS
 * arms, or an unrecoverable events-only grid — the raw per-arm stream carries
 * duplicate dates; this is what gives the three projection tools one strictly
 * date-increasing tranche list apiece.
 */
export function foldSameDateInstallments(
  installments: Installment[],
): Installment[] {
  const out: Installment[] = [];
  const firstByDate = new Map<OCFDate, ResolvedInstallment>();
  for (const inst of installments) {
    if (inst.state !== "RESOLVED") {
      out.push(inst);
      continue;
    }
    const seen = firstByDate.get(inst.date);
    if (seen) {
      seen.amount += inst.amount;
    } else {
      // A fresh copy so the running sum never mutates the caller's installment.
      const merged = { ...inst };
      firstByDate.set(inst.date, merged);
      out.push(merged);
    }
  }
  return out;
}
