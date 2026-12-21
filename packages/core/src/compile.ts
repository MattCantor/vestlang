// The canonical compile: a template, a per-grant runtime, and a total share
// count become exact integer installments.
//
// The engine is vestlang's own. The allocator, date math, and fold are all
// vestlang primitives; this file adds the orchestration that walks the canonical
// IR, with the cliff applied by date rather than by occurrence index (see
// expandAnchored).
//
// One engine, two output shapes:
//   compile(...)             -> { date, amount: string }[]  (OCF-native)
//   compileToInstallments(…) -> { date, amount: number }[]  (consumed by extended)

import type {
  OCTDate,
  VestingRuntime,
  OCFVestingTermsV2,
  OCFVestingStatement,
} from "@vestlang/types";
import {
  addPeriod,
  allocateEvents,
  expandStatementGrid,
  MILESTONE_GRID,
  scheduleOf,
  statementAnchors,
  type CliffInput,
  type RawEvent,
} from "@vestlang/primitives";
import { CONTINGENT_START_SENTINEL, numericToFraction } from "@vestlang/utils";
import {
  assertValidVestingRuntime,
  assertValidVestingScheduleTemplate,
} from "./validate";

/** OCF-native vesting event — amount as a decimal string. */
export interface CompiledEvent {
  date: OCTDate;
  amount: string;
}

/** Numeric installment — for extended's downstream rendering. */
export interface CompiledInstallment {
  date: OCTDate;
  amount: number;
}

/**
 * Lower one statement onto the shared grid kernel. The cliff is a duration from
 * the anchor (so the lump lands on its true date, off-grid or not). `origin`
 * carries the chain's first date, the grant's single vesting day that every MONTHS
 * grid anchors to; it defaults to `anchor`.
 *
 * An event hold (`event_condition`) overrides the time cliff's lump: while the
 * condition's event hasn't fired the whole grid is held (this returns no events);
 * once it fires the grid folds at max(time baseline date, firing) as ONE
 * proportional cliff — the lump takes whatever share of the grid accrued by then.
 * The stored time `cliff`'s percentage is the interchange-facing baseline and is not
 * applied as its own lump; only its date contributes (the floor in the max).
 */
const expandAnchored = (
  statement: OCFVestingStatement,
  anchor: OCTDate,
  dom: VestingRuntime["vestingDayOfMonth"],
  firingFor: (eventId: string) => OCTDate | undefined,
  origin: OCTDate = anchor,
): RawEvent[] => {
  // Narrow once on `schedule` presence. A pure milestone carries no time grid in
  // storage, so it folds on the degenerate one-lump grid (see MILESTONE_GRID). A
  // scheduled statement reads its grid and cliff straight off `statement.schedule`.
  const schedule = scheduleOf(statement);
  const grid = schedule ?? MILESTONE_GRID;
  const cliffSpec = schedule?.cliff;

  // The time baseline date, when the statement carries a time cliff.
  const baselineDate = cliffSpec
    ? addPeriod(anchor, cliffSpec.length, cliffSpec.period_type, dom)
    : undefined;

  // Map the statement's source shape onto the firing-blind CliffInput; the helper
  // owns the arm decision, the proportional fold, and the kernel call. An event
  // hold whose firing is absent skips (no tranches — a pure milestone always takes
  // this path while unfired); fired, it folds the held grid proportionally at the
  // firing, with the time baseline as a floor.
  let cliff: CliffInput;
  if (statement.event_condition) {
    const firing = firingFor(statement.event_condition.event_id);
    cliff =
      firing === undefined
        ? { kind: "skip" }
        : { kind: "proportional", firing, floor: baselineDate };
  } else if (cliffSpec && baselineDate !== undefined) {
    cliff = {
      kind: "fixed",
      baselineDate,
      // Stored as a Numeric decimal; the kernel works in exact rational.
      percentage: numericToFraction(cliffSpec.percentage),
    };
  } else {
    cliff = { kind: "none" };
  }

  return expandStatementGrid(
    {
      anchor,
      origin,
      period: grid.period,
      periodType: grid.period_type,
      occurrences: grid.occurrences,
      stmtFraction: numericToFraction(statement.percentage),
      statementOrder: statement.order,
      dom,
    },
    cliff,
  );
};

/**
 * Expand a template + runtime to the raw fraction-events the allocator consumes —
 * the front half of `compile`, split out so the evaluator can run its own
 * provenance-carrying allocate over the same expansion (one allocation algorithm
 * feeds the public compile path and the eval-time breakdown). It RETAINS the full
 * compile-path validation: the safe-integer guard plus both `assertValid*` checks,
 * so no caller gets a silently-unvalidated expansion. The output is a pre-allocation
 * `RawEvent[]` carrying the `statementOrder` core already stamps — categorically not
 * an installment and not attribution.
 */
export const expandTemplateToRawEvents = (
  template: OCFVestingTermsV2,
  totalShares: number,
  runtime: VestingRuntime,
): RawEvent[] => {
  // Safe-integer, not merely integer: Number.isInteger(2 ** 53 + 2) is true,
  // but the allocator's Number cast needs MAX_SAFE (see floorSharesAt).
  if (!Number.isSafeInteger(totalShares) || totalShares < 0) {
    throw new Error(
      `totalShares must be a non-negative safe integer (got ${totalShares})`,
    );
  }
  assertValidVestingScheduleTemplate(template);
  assertValidVestingRuntime(runtime, template);

  // The event-hold firing lookup: a statement's `event_condition` releases its grid
  // only once the matching firing is present in the runtime. Built once and shared.
  // Empty in the firing-blind storable world (StoredTerms carries no firings),
  // so every event-held statement reads as unfired there and projects nothing.
  const firingByEvent = new Map<string, OCTDate>(
    (runtime.eventFirings ?? []).map((f) => [f.event_id, f.date]),
  );
  const firingFor = (eventId: string): OCTDate | undefined =>
    firingByEvent.get(eventId);

  // Sentinel-skip: a contingent start whose event hasn't been re-resolved has no
  // real date, so nothing is dated. This reads the sentinel VALUE and never lets it
  // reach the date grid, where a run off year 9999 would overflow the stepper. A
  // resolved contingent start arrives here with a real date instead (rehydrate
  // substitutes it into a projection-only runtime).
  if (runtime.startDate === CONTINGENT_START_SENTINEL) return [];

  // Each statement anchors where the previous one ended, chaining from the start,
  // and every MONTHS grid lands on the start's day-of-month (its origin). The
  // validator above guarantees a startDate whenever there is a statement.
  const rawEvents: RawEvent[] = [];
  const origin = runtime.startDate as OCTDate;
  for (const { statement, anchor, dom } of statementAnchors(
    template.statements,
    origin,
    runtime.vestingDayOfMonth,
  )) {
    rawEvents.push(
      ...expandAnchored(statement, anchor, dom, firingFor, origin),
    );
  }
  return rawEvents;
};

/**
 * Core compile, numeric. Expands every statement onto the shared grid, then hands
 * the whole event stream to the kernel's allocator, which orders it and turns the
 * fractions into exact integer shares (with the grant-date fold applied).
 */
const compileRaw = (
  template: OCFVestingTermsV2,
  totalShares: number,
  runtime: VestingRuntime,
): CompiledInstallment[] =>
  allocateEvents(
    expandTemplateToRawEvents(template, totalShares, runtime),
    totalShares,
    runtime.grantDate,
  );

/**
 * Compile to numeric installments ({ date, amount: number }), for extended's
 * downstream rendering.
 *
 * `compile` does not certify allocatability — pair it with
 * `validateTemplateAllocatable`. There is no allocatability check here: an
 * over-allocating template (statements summing past 100%) compiles to an
 * over-vesting installment stream with no finding, warning, or throw — the
 * allocator over-vests by design and doesn't clamp. Run
 * `validateTemplateAllocatable` / `templateAllocationFindings` first if you need
 * to know whether the template fits the grant.
 */
export const compileToInstallments = (
  template: OCFVestingTermsV2,
  totalShares: number,
  runtime: VestingRuntime,
): CompiledInstallment[] => compileRaw(template, totalShares, runtime);

/**
 * Compile to OCF-native vesting events ({ date, amount: string }), the
 * shape OCF-Tools consumes directly.
 *
 * `compile` does not certify allocatability — pair it with
 * `validateTemplateAllocatable`. Same caveat as `compileToInstallments`: this
 * validates structure and runtime but not allocatability, so an over-allocating
 * template silently compiles to an over-vesting stream (no finding/warning/throw).
 * A consumer that wants to refuse an over-100% template must call
 * `validateTemplateAllocatable` / `templateAllocationFindings` before compiling.
 */
export const compile = (
  template: OCFVestingTermsV2,
  totalShares: number,
  runtime: VestingRuntime,
): CompiledEvent[] =>
  compileRaw(template, totalShares, runtime).map((e) => ({
    date: e.date,
    amount: String(e.amount),
  }));
