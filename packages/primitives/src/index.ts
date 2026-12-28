// `@vestlang/primitives` — the shared engine substrate both the reference
// compiler (`@vestlang/core`) and the resolution side (`@vestlang/evaluator`) sit
// on: policy-aware date math (incl. satisfiesRelation), the exact-integer
// allocator, the grid kernel, the anchor-date fold, the per-statement anchor
// walk, the static empty-window analyses (date windows and same-anchor gates),
// and the installment cap. Pure substrate — no compiler, no resolution.
// Fraction arithmetic and the contingent-start sentinel live in `@vestlang/utils`.

// Named rather than `export *`: dates.ts also holds plain comparisons that only
// the engine's own modules use. Front-end code gets those from `@vestlang/utils`.
export {
  addDays,
  addMonthsRule,
  addPeriod,
  advanceCursor,
  satisfiesRelation,
} from "./dates.js";
export * from "./allocate.js";
export * from "./fold.js";
export * from "./kernel.js";
export * from "./grid.js";
export * from "./anchors.js";
export * from "./window.js";
export * from "./same-anchor.js";
export * from "./limits.js";
export * from "./canonical-schema.js";
