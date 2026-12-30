// `@vestlang/vesting-math` — the shared engine substrate both the reference
// compiler (`@vestlang/core`) and the resolution side (`@vestlang/evaluator`) sit
// on: policy-aware date math, the check that a date is real, the exact-integer
// allocator, the grid kernel, the exact fractions shares are computed in, reading
// stored percentages, the anchor-date fold, and the installment cap. Pure
// substrate — no compiler, no resolution. Its one dependency is OCF's types.
//
// The helpers these are built from (fraction arithmetic, the decimal parser, plain
// date comparisons) are left out. Front-end code that needs to compare dates gets
// that from `@vestlang/utils`.

// Meant for use outside the engine: stepping dates by a period, laying a statement
// out as dated events, and turning those events into whole shares.
export { DEFAULT_VESTING_DAY_OF_MONTH, addPeriod } from "./dates.js";
export {
  expandStatementGrid,
  type CliffInput,
  type GridParams,
} from "./grid.js";
export {
  allocateWithProvenance,
  type AllocationContribution,
  type ProvenancedAllocation,
  type RawEvent,
} from "./kernel.js";
export { floorSharesAt } from "./allocate.js";
export { numericToFraction } from "./numeric.js";
export type { BigRational, Fraction } from "./fractions.js";
export { MAX_INSTALLMENTS } from "./limits.js";

// Exported for the compiler, `@vestlang/core`. Vestlang imports some of these too,
// but only in tests that check its own copy against the engine's.
export { allocateEvents } from "./kernel.js";
export {
  NUMERIC_PATTERN_SOURCE,
  sumShares,
  tryNumericToFraction,
} from "./numeric.js";
export { isValidCalendarDate } from "./calendar.js";

// Still imported by vestlang's own code, and not meant to stay public. The compiler
// uses `advanceCursor` and `installmentCapMessage` too, so those two can't be
// deleted just because vestlang stops importing them.
export { addDays, addMonthsRule, advanceCursor } from "./dates.js";
export { allocateVector } from "./allocate.js";
export { byDateOrderOccurrence, foldToGrantDate } from "./fold.js";
export { gridDate } from "./kernel.js";
export { installmentCapMessage } from "./limits.js";
