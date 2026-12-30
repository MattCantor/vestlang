// `@vestlang/conditions` — what a gate's BEFORE/AFTER conditions can and can't
// admit, worked out from the DSL syntax tree alone: the rule for a single
// comparison, whether a set of fixed-date bounds leaves any date open, and whether
// a gate that compares an anchor with itself can ever hold.
//
// The linter and the evaluator both ask these questions and neither depends on the
// other, so the answers live here. The engine underneath (`@vestlang/vesting-math`)
// knows nothing of the syntax tree.

export * from "./relation.js";
export * from "./window.js";
export * from "./same-anchor.js";
