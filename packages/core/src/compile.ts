// The canonical compile: a template, a per-grant runtime, and a total share
// count become exact integer installments.
//
// The engine is vestlang's own. The allocator, date math, and fold all come
// from `@vestlang/vesting-math`; this file adds the orchestration that walks the
// canonical IR, with the cliff applied by date rather than by occurrence index
// (see expandAnchored).
//
// Two entry points over one calculation:
//   compileWithProvenance(…) -> numeric installments, plus which statement each
//                               piece of them came from
//   compile(…)               -> the same installments in OCF's shape, with each
//                               amount as a decimal string

import type {
  OCFDate,
  OCFVesting,
  OCFVestingTermsV2,
} from "@open-captable/ocf-types";
import {
  addPeriod,
  allocateWithProvenance,
  expandStatementGrid,
  numericToFraction,
  type CliffInput,
  type RawEvent,
} from "@vestlang/vesting-math";
import { MILESTONE_GRID, scheduleOf, statementAnchors } from "./anchors";
import { CONTINGENT_START_SENTINEL } from "./contingent-start";
import {
  assertValidVestingRuntime,
  assertValidVestingScheduleTemplate,
} from "./validate";
import type { OCFVestingStatement, VestingRuntime } from "./types";

/**
 * One vesting installment: a date and the whole number of shares that vest on it.
 *
 * Everything scheduled before the grant date is combined into a single installment
 * on the grant date. Apart from that, installments are not merged by date, so two
 * statements that vest on the same day can give two installments with that date.
 */
export interface CompiledInstallment {
  /** The date the shares vest. */
  date: OCFDate;
  /** Whole shares, as a number. */
  amount: number;
}

/**
 * The shares one statement of the template vests at one point in its schedule.
 * Contributions are never merged, whether across statements or within one, so each
 * can be traced to the statement it came from even where several of them make up a
 * single installment.
 */
export interface CompiledContribution {
  /**
   * The date the shares vest. This is `scheduledDate`, unless that falls before the
   * grant date, in which case it is the grant date.
   */
  date: OCFDate;
  /**
   * The date the template's schedule puts the shares on, before the grant date is
   * taken into account. For shares held back by a cliff or an event, it is the date
   * they are released.
   */
  scheduledDate: OCFDate;
  /** The `order` of the statement the shares come from. */
  statementOrder: number;
  /**
   * Which installment of the statement's schedule this is, counting from 1. It is 0
   * for the lump released on a cliff date, or when an event fires after holding
   * installments back. The installments that follow a lump keep their own positions,
   * so after a 12-month cliff on a monthly schedule the next row is 13.
   *
   * A milestone, meaning a statement with an event condition and no schedule, gives
   * a single row: 0 if its event fired after the statement's start, 1 if it fired on
   * or before it.
   *
   * Positions can have gaps, because an installment that rounds to zero whole shares
   * has no row.
   */
  occurrence: number;
  /** Whole shares, as a number. */
  amount: number;
}

/** What `compileWithProvenance` returns: one vesting schedule, seen two ways. */
export interface CompiledWithProvenance {
  /** The schedule itself, in date order. */
  installments: CompiledInstallment[];
  /**
   * The same shares broken down by the statement they came from. The amounts add up
   * to the same total as the installments'.
   *
   * Rows are sorted by scheduled date, then statement order, then occurrence. They
   * are not grouped by statement: where two statements overlap, their rows
   * interleave.
   */
  contributions: CompiledContribution[];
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
  anchor: OCFDate,
  dom: VestingRuntime["vestingDayOfMonth"],
  firingFor: (eventId: string) => OCFDate | undefined,
  origin: OCFDate = anchor,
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
 * Check the share count, the template and the runtime, in that order, then lay every
 * statement out as dated fractions of the grant. Turning those into whole shares is
 * the allocator's job.
 */
const expandTemplate = (
  template: OCFVestingTermsV2,
  totalShares: number,
  runtime: VestingRuntime,
): RawEvent[] => {
  // Safe-integer, not merely integer: Number.isInteger(2 ** 53 + 2) is true,
  // but the allocator's Number cast needs MAX_SAFE (see cumulativeRoundDown).
  if (!Number.isSafeInteger(totalShares) || totalShares < 0) {
    throw new Error(
      `totalShares must be a non-negative safe integer (got ${totalShares})`,
    );
  }
  assertValidVestingScheduleTemplate(template);
  assertValidVestingRuntime(runtime, template);

  // The event-hold firing lookup: a statement's `event_condition` releases its grid
  // only once the matching firing is present in the runtime. Built once and shared.
  // Empty when the runtime carries no firings, so every event-held statement
  // reads as unfired and projects nothing.
  const firingByEvent = new Map<string, OCFDate>(
    (runtime.eventFirings ?? []).map((f) => [f.event_id, f.date]),
  );
  const firingFor = (eventId: string): OCFDate | undefined =>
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
  const origin = runtime.startDate as OCFDate;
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
 * Compile a template for one grant, and report which statement each piece of the
 * result came from. `installments` is the vesting schedule, with amounts as numbers;
 * `contributions` breaks the same shares down by statement.
 *
 * Both lists are empty while `runtime.startDate` is CONTINGENT_START_SENTINEL, since
 * a grant whose vesting start isn't known yet has no dates to vest on.
 *
 * Throws if `totalShares` is not a non-negative safe integer, if the template or the
 * runtime is invalid, or if a cliff releases less than 100% of its statement with no
 * installment after it to carry the rest. It does not check that the template fits
 * the grant: one whose statements add up to more than 100% compiles, without a
 * warning, to a schedule that vests more than `totalShares`. To refuse such a
 * template, call `validateTemplateAllocatable` or `templateAllocation` first.
 */
export const compileWithProvenance = (
  template: OCFVestingTermsV2,
  totalShares: number,
  runtime: VestingRuntime,
): CompiledWithProvenance =>
  allocateWithProvenance(
    expandTemplate(template, totalShares, runtime),
    totalShares,
    runtime.grantDate,
  );

/**
 * Compile a template for one grant to OCF vesting events (`OCFVesting`: a date and a
 * decimal-string amount), the shape OCF-Tools consumes directly. These are the
 * installments `compileWithProvenance` returns, with each amount written as a string.
 *
 * Throws if `totalShares` is not a non-negative safe integer, if the template or the
 * runtime is invalid, or if a cliff releases less than 100% of its statement with no
 * installment after it to carry the rest. It does not check that the template fits
 * the grant: one whose statements add up to more than 100% compiles, without a
 * warning, to a schedule that vests more than `totalShares`. To refuse such a
 * template, call `validateTemplateAllocatable` or `templateAllocation` first.
 */
export const compile = (
  template: OCFVestingTermsV2,
  totalShares: number,
  runtime: VestingRuntime,
): OCFVesting[] =>
  compileWithProvenance(template, totalShares, runtime).installments.map(
    ({ date, amount }) => ({ date, amount: String(amount) }),
  );
