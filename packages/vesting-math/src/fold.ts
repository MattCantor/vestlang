// The anchor-date fold: amounts dated before `cliffDate` collapse onto
// `cliffDate`, amounts on or after pass through. Used directly by
// `foldToGrantDate`; in-repo the fold is reached via that wrapper (the kernel's
// grant-date fold and the evaluator's unresolved-arm folds).

import type { OCFDate } from "@open-captable/ocf-types";
import { eq, lt } from "./dates.js";

// The boundary both the fold and the provenance allocator key on: a date before
// the anchor relocates onto it, a date at or after it stays put. The fold
// aggregates the relocated amounts; `allocateWithProvenance` relocates each
// provenance row's date by this same rule, so the two never drift on which side
// of the anchor a date falls.
export const relocateToCliffDate = (
  date: OCFDate,
  cliffDate: OCFDate,
): OCFDate => (lt(date, cliffDate) ? cliffDate : date);

/**
 * Fold a parallel (dates, amounts) series against an anchor `cliffDate`:
 *   - amounts strictly before cliffDate aggregate; the aggregate is emitted on
 *     cliffDate either when the run ends before it, or — if non-zero — when the
 *     next date is past it,
 *   - the amount exactly on cliffDate absorbs the running aggregate,
 *   - amounts after cliffDate pass through unchanged.
 * Each emission spends the aggregate, so it resets to zero — a second date on
 * the cliff (e.g. installments from two statements) emits only its own amount.
 */
export function foldByCliffDate(
  dates: OCFDate[],
  amounts: number[],
  cliffDate: OCFDate,
): { date: OCFDate; amount: number }[] {
  const out: { date: OCFDate; amount: number }[] = [];
  let aggregate = 0;
  let cliffResolved = false;

  for (let i = 0; i < dates.length; i++) {
    const date = dates[i];
    const amt = amounts[i];

    const isBefore = lt(date, cliffDate);
    const isAt = eq(date, cliffDate);

    // Dates before the cliff only aggregate.
    if (isBefore) {
      aggregate += amt;
      // If this is the last date and we're still before the cliff, emit the
      // aggregate on the cliff date.
      if (i === dates.length - 1) {
        out.push({ date: cliffDate, amount: aggregate });
        aggregate = 0;
      }
      continue;
    }

    // Date exactly on the cliff absorbs the aggregate.
    if (isAt) {
      aggregate += amt;
      out.push({ date, amount: aggregate });
      aggregate = 0;
      cliffResolved = true;
      continue;
    }

    // Cliff date falls strictly between the previous date and this one: flush
    // the (non-zero) aggregate onto the cliff date before this installment.
    if (!cliffResolved && lt(cliffDate, date) && aggregate > 0) {
      out.push({ date: cliffDate, amount: aggregate });
      aggregate = 0;
      cliffResolved = true;
    }
    out.push({ date, amount: amt });
  }

  return out;
}

/**
 * The grant-date specialization: aggregate pre-grant amounts onto the grant date
 * and return the rewritten parallel series. (Relocated `evaluateGrantDate`.)
 */
export function foldToGrantDate(
  dates: OCFDate[],
  amounts: number[],
  grantDate: OCFDate,
): { dates: OCFDate[]; amounts: number[] } {
  const folded = foldByCliffDate(dates, amounts, grantDate);

  return {
    dates: folded.map((v) => v.date),
    amounts: folded.map((v) => v.amount),
  };
}

// The order the allocator walks events in: by date, then statement order, then
// occurrence (so a cliff lump, occurrence 0, leads its day). The evaluator sorts its
// display rows with its own copy of this rule, and the two must agree, or the rows
// would be shown in a different order from the one their shares were allocated in. A
// missing key counts as 0 in both; a `RawEvent` always carries them.
export const byDateOrderOccurrence = (
  a: { date: OCFDate; statementOrder?: number; occurrence?: number },
  b: { date: OCFDate; statementOrder?: number; occurrence?: number },
): number => {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  const order = (a.statementOrder ?? 0) - (b.statementOrder ?? 0);
  if (order !== 0) return order;
  return (a.occurrence ?? 0) - (b.occurrence ?? 0);
};
