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

// The public API: what a caller needs to check a template and a grant's runtime,
// compile them, and read the result. No other package in this repository imports
// `assertValidVestingRuntime`; it is here for whoever installs this one.
export type {
  EventFiring,
  OCFVestingStatement,
  RuntimeBase,
  VestingRuntime,
} from "./types";
export {
  assertValidVestingRuntime,
  validateTemplateAllocatable,
  validateVestingRuntime,
  validateVestingScheduleTemplate,
  type AllocatableValidationResult,
  type RuntimeValidationResult,
  type StructuralValidationResult,
  type ValidationError,
} from "./validate";
export { templateAllocation, type TemplateAllocation } from "./allocation";
export { compile } from "./compile";
export { statementAnchors, type StatementAnchor } from "./anchors";
export {
  CONTINGENT_START_SENTINEL,
  isContingentStartSentinel,
} from "./contingent-start";

// Exported only because vestlang's evaluator and pipeline use them, in their code
// or their tests.
// `compile` runs the same template check and event expansion itself, so a caller
// outside this repository can use that instead.
export { assertValidVestingScheduleTemplate } from "./validate";
export {
  compileToInstallments,
  expandTemplateToRawEvents,
  type CompiledInstallment,
} from "./compile";
