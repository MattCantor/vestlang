// `@vestlang/primitives` — the shared engine substrate both the reference
// compiler (`@vestlang/core`) and the resolution side (`@vestlang/evaluator`) sit
// on: policy-aware date math, the exact-integer allocator, the grid kernel, the
// exact fractions shares are computed in, reading stored percentages, the
// anchor-date fold, and the installment cap. Pure substrate — no compiler, no
// resolution.

// Named rather than `export *`: dates.ts also holds plain comparisons that only
// the engine's own modules use. Front-end code gets those from `@vestlang/utils`.
export { addDays, addMonthsRule, addPeriod, advanceCursor } from "./dates.js";
// Also named: the fraction arithmetic and the decimal parser stay internal.
export type { BigRational, Fraction } from "./fractions.js";
export {
  NUMERIC_PATTERN_SOURCE,
  numericToFraction,
  sumShares,
  tryNumericToFraction,
} from "./numeric.js";
export * from "./allocate.js";
export * from "./fold.js";
export * from "./kernel.js";
export * from "./grid.js";
export * from "./limits.js";
