// Rehydration: turn a stored canonical artifact + the world's named-event firings
// into the runtime witnesses a reload needs — the contingent start's real date AND
// each event-held cliff's condition firing, surfaced read-only.
//
// Two storage facts get re-derived here, both firing-invariant in the artifact:
//   - A contingent START is a DATE base whose `runtime.startDate` is the
//     CONTINGENT_START_SENTINEL, with the start's recipe under the one reserved
//     `evt:start` sidecar key. Rehydration re-derives the real date and substitutes
//     it into the projection-only runtime's startDate (the artifact keeps the
//     sentinel).
//   - An event-held CLIFF stores an `event_condition.event_id` on a statement: a
//     real user event (the SoR knows its firing) or a synthetic `evt:<n>` whose
//     recipe re-resolves to the held date (the later of two events, a gated date).
//     Rehydration re-derives each condition's firing from the world and puts it on
//     `runtime.eventFirings`, the channel core.compile reads to fold the cliff. A
//     recipe measured from `vestingStart` is resolved against the anchor of the
//     statement it holds, taken from the same anchor walk core.compile grids on.
//
// The stored artifact is FROZEN and stays contingent forever (it bakes no date —
// firing-invariant by construction, so a later backdated correction re-derives
// cleanly). Rehydration never mutates it. The re-resolution rides the existing
// selector layer, so the edge cases fall out for free: a `LATER_OF` is an open
// upper bound that doesn't resolve until its event fires (no premature witness),
// and a re-resolved witness takes the corrected date directly (back-dated
// corrections stay sane).

import type {
  Blocker,
  DeadBlocker,
  OCFDate,
  ResolutionContextInput,
  SourceMap,
  UnresolvedBlocker,
  VestingNodeExpr,
} from "@vestlang/types";
import type { StoredTerms, OCFVestingTermsV2, Schedule } from "@vestlang/types";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import {
  CONTINGENT_START_SENTINEL,
  statementAnchors,
  type OCFVestingStatement,
  type StatementAnchor,
  type VestingRuntime,
} from "@vestlang/core";
import { DEFAULT_VESTING_DAY_OF_MONTH } from "@vestlang/vesting-math";
import { eventBaseId, referencesVestingStart } from "@vestlang/walk";
import { createEvaluationContext } from "../utils.js";
import { evaluateVestingNodeExpr } from "../interpret/selectors.js";
import { partitionResolutionBlockers } from "../interpret/blockerTree.js";
import { isPickedResolved, type PickReturn } from "../interpret/utils.js";
import type { CliffEvaluationContext } from "../interpret/vestingNode/vestingBase.js";
import {
  assertReloadKeysReserved,
  classifyStartPartition,
  isSyntheticEventId,
  SYNTHETIC_START_EVENT_ID,
} from "./synthetic.js";

export interface RehydrateResult {
  // The projection-only runtime: the stored runtime with a resolved contingent
  // start substituted into `startDate` AND each re-derived event-held cliff firing
  // on `eventFirings` (so the caller compiles a real projection — the start anchors
  // the grid, the cliff firings fold it). When the `evt:start` recipe is unresolved
  // the sentinel stays and the compiler's sentinel-skip projects nothing; an
  // unfired cliff condition leaves no firing, so core.compile holds that grid. The
  // STORED artifact is never mutated — this is a fresh runtime.
  runtime: VestingRuntime;
  // The newly-derived contingent start, when the `evt:start` recipe resolved on
  // this reload; null when it's unresolved or there is no contingent start.
  // Re-emitted on every reload where the start resolves (the artifact stays
  // contingent — Decision 8 — so this is idempotent).
  startToApply: { date: OCFDate } | null;
  // The contingent start's blockers when its recipe didn't resolve, split by the
  // closed-world reading: `pending` is still-waiting (the event hasn't fired),
  // `dead` can never resolve (it fired outside its window). Both always present,
  // disjoint. Advisory, like the `template`-arm blockers at emit time.
  pending: UnresolvedBlocker[];
  dead: DeadBlocker[];
}

// Thrown when a stored artifact carries a contingent-start recipe that no longer
// reparses to a single clean anchor — a corrupt or hand-edited sidecar. The
// artifact is untrusted input (it lives in external storage and may be
// hand-edited), so this is the engine's signal that it is genuinely damaged, not a
// transient pending state.
//
// Boundaries discriminate this by the literal `name` tag, NOT `instanceof`: the
// evaluator can be loaded across module realms (a CJS consumer alongside this ESM
// build), where `instanceof` against a duplicated class silently misses. Use
// `isRehydrateDefinitionError` and key on the tag.
//
// The underlying parser/grammar throw is carried on `cause` for logging only — it
// is the raw `Expected "DATE", …` text and must not be surfaced to an operator.
export class RehydrateDefinitionError extends Error {
  readonly name = "RehydrateDefinitionError";
  // The reserved key whose recipe failed to reparse, so the refusal can name it.
  readonly event_id: string;
  // The exact string that failed to reparse (for diagnostics).
  readonly definition: string;
  // The original throw (peggy SyntaxError, a shape guard, a semantic-action error).
  readonly cause: unknown;

  constructor(args: {
    event_id: string;
    definition: string;
    cause: unknown;
    message?: string;
  }) {
    super(
      args.message ??
        `Could not reparse the stored recipe for "${args.event_id}".`,
    );
    this.event_id = args.event_id;
    this.definition = args.definition;
    this.cause = args.cause;
  }
}

export const isRehydrateDefinitionError = (
  e: unknown,
): e is RehydrateDefinitionError =>
  e instanceof Error && e.name === "RehydrateDefinitionError";

// Thrown when a stored artifact carries the contingent-start sentinel in
// `runtime.startDate` but has no `evt:start` recipe to re-derive the real date —
// the contingency marker was dropped, so the artifact is corrupt (it would project
// an obviously-wrong far-future schedule, or nothing). A pure corruption guard
// reading the sentinel VALUE (not the rehydrate override decision, which keys on
// the recipe's presence). Tagged like the other reload refusals.
export class RehydrateMissingStartMarkerError extends Error {
  readonly name = "RehydrateMissingStartMarkerError";
  constructor() {
    super(
      `The artifact's startDate is the contingent-start sentinel but it carries no "${SYNTHETIC_START_EVENT_ID}" recipe to re-derive the real start.`,
    );
  }
}

export const isRehydrateMissingStartMarkerError = (
  e: unknown,
): e is RehydrateMissingStartMarkerError =>
  e instanceof Error && e.name === "RehydrateMissingStartMarkerError";

// Thrown for the other half of the start biconditional: a stored artifact carries
// an `evt:start` recipe but its `startDate` is NOT the contingent-start sentinel
// (a real date, or undefined). The recipe could never be applied — left unguarded,
// the override below would re-derive the event date and silently overwrite a genuine
// stored start. A vestlang-produced artifact can't reach this state (the save guard
// enforces the same biconditional), so it signals a corrupt or hand-edited artifact.
// Mirrors the save side's second branch; tagged like the other reload refusals.
export class RehydrateUnexpectedStartError extends Error {
  readonly name = "RehydrateUnexpectedStartError";
  constructor() {
    super(
      `The artifact carries an "${SYNTHETIC_START_EVENT_ID}" recipe but the startDate is not the contingent-start sentinel.`,
    );
  }
}

export const isRehydrateUnexpectedStartError = (
  e: unknown,
): e is RehydrateUnexpectedStartError =>
  e instanceof Error && e.name === "RehydrateUnexpectedStartError";

// A valid wrapped recipe yields exactly one plain, unchained schedule. Anything
// else means the recipe smuggled in a connector (`PLUS`, a `THEN` tail), and
// reading `program[0]` would silently drop the rest, so it's refused.
const reparseSchedule = (source: string): Schedule => {
  const program = normalizeProgram(parse(source));
  if (program.length !== 1) {
    throw new Error(
      `reparse: expected a single statement, got ${program.length}`,
    );
  }
  const stmt = program[0];
  if (stmt.chained) {
    throw new Error("reparse: unexpected chained statement");
  }
  if (stmt.expr.type !== "SCHEDULE") {
    throw new Error(
      `reparse: expected a single schedule, got ${stmt.expr.type}`,
    );
  }
  return stmt.expr;
};

/**
 * Re-parse a stored start recipe back into a `VestingNodeExpr`, through the same
 * production pipeline that produced it (`parse` → `normalizeProgram`), so it
 * re-normalizes to the identical canonical shape, the `parse`/`stringify` fixpoint
 * that rehydration relies on.
 *
 * The recipe is wrapped as the `FROM` anchor of a throwaway statement
 * (`OverEveryOpt` has an empty-string fallback, so no `OVER/EVERY` is needed) and
 * its `vesting_start` extracted. The grammar refuses `vestingStart` in a FROM, so
 * a start recipe that mentions it is rejected here.
 *
 * Any throw here (a peggy parse error, a grammar semantic-action error, or one of
 * the shape guards) is intentional — the call site wraps it into a
 * `RehydrateDefinitionError`.
 */
export const reparseDefinition = (definition: string): VestingNodeExpr =>
  reparseSchedule(`VEST FROM ${definition}`).vesting_start;

// An event-condition recipe came from a cliff, so it goes back in as one: wrapped
// as the `CLIFF` of a throwaway statement. That is the slot where `vestingStart`
// is legal, and the cliff normalizes to the same node lowering rendered.
const reparseConditionDefinition = (
  definition: string,
): VestingNodeExpr<"VESTING_START"> => {
  const cliff = reparseSchedule(`VEST CLIFF ${definition}`).periodicity.cliff;
  if (cliff === undefined) throw new Error("reparse: no cliff in the recipe");
  return cliff;
};

// Run a reparse, converting any failure into the tagged error naming the key.
const reparseAs = <T>(
  eventId: string,
  definition: string,
  reparse: (definition: string) => T,
): T => {
  try {
    return reparse(definition);
  } catch (cause) {
    throw new RehydrateDefinitionError({
      event_id: eventId,
      definition,
      cause,
    });
  }
};

// The node an event condition re-resolves through. A synthetic `evt:<n>` reads
// its sidecar recipe (undefined when the sidecar was dropped: the hold stays
// opaque). A bare real id goes through the trivial `EVENT <id>`, and must come
// back as exactly that event: an id like `vestingStart` would otherwise parse as
// the system anchor and fire on a date the world never produced.
const conditionNode = (
  eventId: string,
  sourceMap: SourceMap,
): VestingNodeExpr<"VESTING_START"> | undefined => {
  if (isSyntheticEventId(eventId)) {
    const recipe = sourceMap[eventId];
    return recipe === undefined
      ? undefined
      : reparseAs(eventId, recipe.definition, reparseConditionDefinition);
  }
  const label = `EVENT ${eventId}`;
  return reparseAs(eventId, label, (definition) => {
    const node = reparseConditionDefinition(definition);
    if (eventBaseId(node) !== eventId) {
      throw new Error(`reparse: "${definition}" is not a bare event`);
    }
    return node;
  });
};

/** Blockers of a non-resolved pick — mirrors the extraction in resolveStatements. */
const blockersOf = (res: PickReturn<unknown>): Blocker[] => {
  if (res.type === "PICKED") {
    return res.meta.type === "UNRESOLVED" ? res.meta.blockers : [];
  }
  return res.blockers;
};

/**
 * Re-derive a stored artifact's contingent start against the (now-updated) grant
 * context and emit a projection-only runtime carrying the resolved date — without
 * touching the frozen artifact.
 *
 * @param template  the stored, frozen canonical spec (read-only). Its statements
 *                  name the event conditions to re-derive, and their order and
 *                  grids give each statement's anchor.
 * @param sourceMap the externalized recipes (`evt:start` and any `evt:<n>` →
 *                  `{ definition }`), empty for a plain dated schedule or a dropped
 *                  sidecar.
 * @param runtime   the stored runtime — `StoredTerms`, firing-free. Its structural
 *                  fields (startDate, grantDate, …) carry through; a contingent
 *                  start's sentinel startDate is replaced with the re-derived date.
 * @param ctxInput  the world: `events` (now including fired named events like
 *                  `ipo`). Re-resolving a witness reads structural state only, so
 *                  no observation time enters here.
 */
export const rehydrate = (
  template: OCFVestingTermsV2,
  sourceMap: SourceMap,
  runtime: StoredTerms,
  ctxInput: ResolutionContextInput,
): RehydrateResult => {
  // Before anything else: every present source-map key must be a reserved synthetic
  // id (`evt:start`, or a numbered `evt:<n>`). A stray key (e.g. `evt_1`, a legal
  // user Ident, or `evt:bogus`) aliases a real user event — re-resolving its
  // tampered recipe would shadow a genuine firing. A dropped sidecar yields an
  // empty map, so this never fires on the legitimate opaque path.
  assertReloadKeysReserved(sourceMap);

  // Damaged-artifact guard: enforce BOTH halves of the start biconditional the save
  // guard enforces, off the shared classifier so the two paths can't drift. This is
  // a pure corruption check reading the sentinel VALUE (see CONTINGENT_START_SENTINEL)
  // and the recipe's presence — NOT the override decision below, which keys on the
  // recipe alone.
  //   - Sentinel startDate, no `evt:start` recipe: the contingency marker was dropped,
  //     so there's nothing to re-derive the real date from — the artifact would
  //     project an obviously-wrong far-future schedule.
  //   - An `evt:start` recipe but a non-sentinel startDate (a real date OR undefined):
  //     left unguarded, the override below would re-derive the event date and silently
  //     overwrite a genuine stored start (#410).
  const partition = classifyStartPartition(runtime.startDate, sourceMap);
  if (partition === "sentinel-without-recipe") {
    throw new RehydrateMissingStartMarkerError();
  }
  if (partition === "recipe-without-sentinel") {
    throw new RehydrateUnexpectedStartError();
  }
  const hasStartRecipe = Object.hasOwn(sourceMap, SYNTHETIC_START_EVENT_ID);

  // The grant's frozen conventions come from the stored runtime, not the caller.
  // The grant date was fixed at issuance, so the start we re-resolve here reads the
  // same value the projection compiles under. The caller still owns world state
  // (events) and grantQuantity; the ctxInput grant date is deliberately ignored. The
  // fallback only matters for a hand-built artifact that omits runtime.grantDate — a
  // persisted one always carries it.
  //
  // The caller's day-of-month policy is ignored too, so it's cleared here. The policy
  // belongs to each stored statement: a start never reads one, and each cliff below
  // resolves under its own statement's.
  //
  // `rehydrate` mode: read the world's attested firings, but DO NOT commit. An
  // EARLIER_OF stored start must stay pending on reload until a real witness fires —
  // committing it to its date floor here would fabricate a firing the world never
  // produced (AC 10).
  const ctx = createEvaluationContext(
    {
      ...ctxInput,
      grantDate: runtime.grantDate ?? ctxInput.grantDate,
      vesting_day_of_month: undefined,
    },
    "rehydrate",
  );

  // Blockers gathered across the start and the event-condition re-resolutions, all
  // split by the closed-world reading once at the boundary below.
  const blockers: Blocker[] = [];

  // --- The contingent start (the evt:start path) ---
  // The OVERRIDE decision keys STRICTLY on the presence of the `evt:start` entry,
  // never on the startDate value (keying on "is it still the sentinel" would bake
  // resolved state into the artifact and break firing-invariance). No recipe → the
  // stored start carries through unchanged (a plain dated schedule, or a dropped
  // sidecar's opaque start).
  let startDate: OCFDate | undefined = runtime.startDate;
  let startToApply: { date: OCFDate } | null = null;
  if (hasStartRecipe) {
    const recipe = sourceMap[SYNTHETIC_START_EVENT_ID];
    const node = reparseAs(
      SYNTHETIC_START_EVENT_ID,
      recipe.definition,
      reparseDefinition,
    );
    const res = evaluateVestingNodeExpr(node, ctx);
    if (isPickedResolved(res)) {
      // Resolved: substitute the re-derived date so the caller compiles real
      // tranches. The stored artifact keeps the sentinel — this is a fresh runtime.
      startDate = res.meta.date;
      startToApply = { date: res.meta.date };
    } else {
      // Unresolved (event not fired) or dead (fired outside its window): keep the
      // sentinel so the projection stays empty (the compiler's sentinel-skip).
      blockers.push(...blockersOf(res));
    }
  }

  // --- The event-held cliffs (the event_condition path) ---
  // Each statement's `event_condition.event_id` is re-derived against the world:
  // a bare real id resolves through the trivial `EVENT <id>`; a synthetic `evt:<n>`
  // re-resolves its sidecar recipe (→ the later of two events, a gated date). The
  // resolved firing rides onto `runtime.eventFirings`, the channel core.compile
  // reads to fold the cliff at max(cliff date, firing). One firing per id (two
  // statements may hold on the same event).
  const holders = new Map<string, OCFVestingStatement[]>();
  for (const stmt of template.statements) {
    const id = stmt.event_condition?.event_id;
    if (id === undefined) continue;
    const list = holders.get(id);
    if (list) list.push(stmt);
    else holders.set(id, [stmt]);
  }

  // A recipe that mentions `vestingStart` means the start of the statement it
  // holds: the head's anchor is the start, a THEN tail's is where the segment
  // before it ended. The anchors come from core.compile's own walk, so the cliff
  // is measured from the same date, and under the same day-of-month policy, as the
  // projection grids the segment on. Walked lazily, and only off a real start; the
  // sentinel has no anchors.
  let anchors: Map<OCFVestingStatement, StatementAnchor> | undefined;
  const anchorOf = (stmt: OCFVestingStatement): StatementAnchor | undefined => {
    if (startDate === undefined || startDate === CONTINGENT_START_SENTINEL)
      return undefined;
    anchors ??= new Map(
      statementAnchors(template.statements, startDate).map((a) => [
        a.statement,
        a,
      ]),
    );
    return anchors.get(stmt);
  };

  const firings = new Map<string, OCFDate>();
  for (const [eventId, stmts] of holders) {
    const node = conditionNode(eventId, sourceMap);
    if (node === undefined) continue;

    let evalCtx: CliffEvaluationContext = ctx;
    if (referencesVestingStart(node)) {
      // Lowering never shares such an id between statements (each has its own
      // anchor, so its own date). Seeing one shared means the artifact was edited.
      if (stmts.length > 1) {
        throw new RehydrateDefinitionError({
          event_id: eventId,
          definition: sourceMap[eventId].definition,
          cause: undefined,
          message: `The stored recipe for "${eventId}" is measured from vestingStart but is held by ${stmts.length} statements.`,
        });
      }
      // No start yet, so no anchor: leave the hold standing and add no blockers.
      // The start's own blockers already say what the grant is waiting on.
      const held = anchorOf(stmts[0]);
      if (held === undefined) continue;
      evalCtx = {
        ...ctx,
        vestingStart: held.anchor,
        vesting_day_of_month: held.dom ?? DEFAULT_VESTING_DAY_OF_MONTH,
      };
    }

    const res = evaluateVestingNodeExpr(node, evalCtx);
    if (isPickedResolved(res)) {
      firings.set(eventId, res.meta.date);
    } else {
      blockers.push(...blockersOf(res));
    }
  }

  const eventFirings = [...firings.entries()].map(([event_id, date]) => ({
    event_id,
    date,
  }));

  const newRuntime: VestingRuntime = {
    ...runtime,
    ...(startDate !== undefined ? { startDate } : {}),
    ...(eventFirings.length > 0 ? { eventFirings } : {}),
  };

  const { pending, dead } = partitionResolutionBlockers(blockers);
  return {
    runtime: newRuntime,
    startToApply,
    pending,
    dead,
  };
};
