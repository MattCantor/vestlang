// `@vestlang/core` — the reference compiler for the Open Cap Table Coalition
// aligned canonical
// interchange. The honest vestlang-blind surface: a resolved, combinator-free
// template plus a per-grant runtime become exact integer installments.
//
// The compiler surface only — the types of what it takes in beyond OCF's own (a
// statement, a grant's runtime), structural/runtime validation, how much of the grant
// a template allocates, the compile entry points, the walk that gives the date
// each statement starts from, and the reserved start date that stands in while a
// vesting start still waits on an event. The shared engine substrate it sits on
// (date math, the allocator, the grid kernel, the fold, the installment cap) lives
// in `@vestlang/vesting-math`; core deliberately does NOT re-export it.

export type {
  EventFiring,
  OCFVestingStatement,
  RuntimeBase,
  VestingRuntime,
} from "./types";
export * from "./validate";
export * from "./allocation";
export * from "./compile";
export { statementAnchors, type StatementAnchor } from "./anchors";
export {
  CONTINGENT_START_SENTINEL,
  isContingentStartSentinel,
} from "./contingent-start";
