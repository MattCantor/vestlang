// `@vestlang/core` — the reference compiler for the Open Cap Table Coalition
// aligned canonical
// interchange. The honest vestlang-blind surface: a resolved, combinator-free
// template plus a per-grant runtime become exact integer installments.
//
// The compiler surface only — structural/runtime validation, how much of the grant
// a template allocates, the compile entry points, and the walk that gives the
// date each statement starts from. The shared engine substrate it sits on (date
// math, the allocator, the grid kernel, the fold, the installment cap) lives in
// `@vestlang/primitives`; core deliberately does NOT re-export it.

export * from "./validate";
export * from "./allocation";
export * from "./compile";
export { statementAnchors, type StatementAnchor } from "./anchors";
