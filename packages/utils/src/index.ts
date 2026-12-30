// `@vestlang/utils` — low-level helpers shared across vestlang: exact-rational
// fraction sums and comparison, splitting and writing OCF `Numeric` decimals, the
// over/under-allocation classification, the decimal-percentage precision analyzer,
// the selector-keyword display helper, calendar-date validation, comparison and day
// counting, the wording of the too-many-installments error, and the `assertNever`
// exhaustiveness guard. Its only dependency is `@vestlang/types`, so the
// authoring-time linter and the input boundaries can share these without an edge
// onto the compiler or evaluator. The math package and the compiler don't use
// them: where they need the same helper, `@vestlang/vesting-math` has its own.

export * from "./fractions.js";
export * from "./numeric.js";
export * from "./precision.js";
export * from "./display.js";
export * from "./dates.js";
export * from "./limits.js";
export * from "./assert.js";
export * from "./stable-key.js";
