// Persisted artifacts whose event-held cliff is measured from `vestingStart`.
//
// Such a cliff stores its event side as a sidecar recipe like
// `EVENT vestingStart +2 months AFTER EVENT ipo`. On reload the recipe goes back
// in as a cliff (the only slot where `vestingStart` parses) and is resolved
// against the anchor of the statement it holds — the grant's start for a head,
// the handoff date for a THEN tail — which is what lowering used when it built the
// artifact. Each case checks the reload against a direct evaluate of the same DSL.

import { describe, it, expect } from "vitest";
import type {
  AsOfContextInput,
  Installment,
  ResolvedInstallment,
  VestingDayOfMonth,
} from "@vestlang/types";
import {
  CONTINGENT_START_SENTINEL,
  compileWithProvenance,
} from "@vestlang/core";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import { evaluateProgram } from "../src/evaluate";
import {
  isRehydrateDefinitionError,
  rehydrate,
  rehydratePersisted,
  toPersisted,
  type PersistedArtifact,
} from "../src/resolve/index";

const GRANT_DATE = "2025-01-15";
const SHARES = 400;

const ctx = (
  events: Record<string, string> = {},
  dom?: VestingDayOfMonth,
): AsOfContextInput => ({
  grantDate: GRANT_DATE,
  events,
  grantQuantity: SHARES,
  asOf: "2035-01-01",
  ...(dom ? { vesting_day_of_month: dom } : {}),
});

const dated = (installments: readonly Installment[]) =>
  installments
    .filter((i): i is ResolvedInstallment => i.state === "RESOLVED")
    .map((i) => ({ date: i.date, amount: i.amount }));

// Persist the way the pipeline does: the firing-blind storable verdict, bundled
// with its sidecar. Persisting with no events is enough — the verdict doesn't read
// firings.
const persist = (dsl: string, dom?: VestingDayOfMonth): PersistedArtifact => {
  const { storable } = evaluateProgram(
    normalizeProgram(parse(dsl)),
    ctx({}, dom),
  );
  if (storable.status !== "template")
    throw new Error(`expected a storable template, got ${storable.status}`);
  return toPersisted(storable);
};

// Reload an artifact under `events`, then compile its frozen template, alongside
// what a direct evaluate of the DSL projects for the same world.
const reload = (
  dsl: string,
  events: Record<string, string>,
  dom?: VestingDayOfMonth,
) => {
  const artifact = persist(dsl, dom);
  const result = rehydratePersisted(artifact, ctx(events));
  const projected = compileWithProvenance(
    artifact.template,
    SHARES,
    result.runtime,
  ).installments;
  const direct = dated(
    evaluateProgram(normalizeProgram(parse(dsl)), ctx(events, dom)).resolvesTo
      .installments,
  );
  return { artifact, result, projected, direct };
};

const firingOf = (
  result: ReturnType<typeof rehydratePersisted>,
  eventId: string,
) => result.runtime.eventFirings?.find((f) => f.event_id === eventId)?.date;

const conditionIds = (artifact: PersistedArtifact) =>
  artifact.template.statements.map((s) => s.event_condition?.event_id);

const DAY_GRID =
  "VEST FROM DATE 2025-01-15 OVER 120 days EVERY 30 days CLIFF vestingStart + 2 months AFTER EVENT ipo";
const MONTH_GRID =
  "VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo";

describe("reloading a held cliff measured from vestingStart", () => {
  it("reloads on a day-count grid and fires at start + 2 months", () => {
    const { artifact, result, projected, direct } = reload(DAY_GRID, {
      ipo: "2025-02-01",
    });
    expect(artifact.sidecar?.vestlang["evt:1"].definition).toBe(
      "EVENT vestingStart +2 months AFTER EVENT ipo",
    );
    expect(firingOf(result, "evt:1")).toBe("2025-03-15");
    expect(projected.length).toBeGreaterThan(0);
    expect(projected).toEqual(direct);
  });

  it("reloads on a monthly grid", () => {
    const { result, projected, direct } = reload(MONTH_GRID, {
      ipo: "2025-02-01",
    });
    expect(firingOf(result, "evt:1")).toBe("2025-03-15");
    expect(projected).toEqual(direct);
  });

  // Saved under a month-end policy with the ipo still to come, reloaded once it has
  // fired. The policy is stored on month-stepped segments only, so that is the one
  // case where the cliff moves to the month's end.
  it.each([
    {
      shape: "a day-count grid",
      dsl: DAY_GRID,
      rows: [
        { date: "2025-03-15", amount: 100 },
        { date: "2025-03-16", amount: 100 },
        { date: "2025-04-15", amount: 100 },
        { date: "2025-05-15", amount: 100 },
      ],
    },
    {
      shape: "a milestone with no schedule",
      dsl: "VEST FROM DATE 2025-01-15 CLIFF vestingStart + 2 months AFTER EVENT ipo",
      rows: [{ date: "2025-03-15", amount: 400 }],
    },
    {
      shape: "a monthly grid",
      dsl: MONTH_GRID,
      rows: [
        { date: "2025-03-31", amount: 200 },
        { date: "2025-04-30", amount: 100 },
        { date: "2025-05-31", amount: 100 },
      ],
    },
  ])("reloads $shape saved under LAST_DAY_OF_MONTH", ({ dsl, rows }) => {
    const { artifact, projected, direct } = reload(
      dsl,
      { ipo: "2025-02-01" },
      "LAST_DAY_OF_MONTH",
    );
    expect(artifact.runtime).toEqual({
      startDate: "2025-01-15",
      grantDate: "2025-01-15",
    });
    expect(projected).toEqual(rows);
    expect(direct).toEqual(rows);
  });

  it("ignores a policy written onto a day-count segment", () => {
    const artifact = persist(DAY_GRID, "LAST_DAY_OF_MONTH");
    const [statement] = artifact.template.statements;
    if (!("schedule" in statement)) throw new Error("expected a schedule");
    const template = {
      ...artifact.template,
      statements: [
        {
          ...statement,
          schedule: {
            ...statement.schedule,
            vesting_day_of_month: "LAST_DAY_OF_MONTH" as const,
          },
        },
      ],
    };
    const result = rehydratePersisted(
      { ...artifact, template },
      ctx({ ipo: "2025-02-01" }),
    );
    expect(firingOf(result, "evt:1")).toBe("2025-03-15");
    expect(
      compileWithProvenance(template, SHARES, result.runtime).installments[0],
    ).toEqual({ date: "2025-03-15", amount: 100 });
  });

  it("reads the policy from the artifact, not from the reloading caller", () => {
    const artifact = persist(MONTH_GRID);
    const result = rehydratePersisted(
      artifact,
      ctx({ ipo: "2025-02-01" }, "LAST_DAY_OF_MONTH"),
    );
    expect(firingOf(result, "evt:1")).toBe("2025-03-15");
  });

  it("measures a THEN tail's cliff from the tail's own start, not the grant's", () => {
    // ipo 2025-04-01 is after the grant-start reading (2025-03-15), which would be
    // dead, and before the tail reading (2025-07-15), which holds and then fires.
    const { result, projected, direct } = reload(
      "0.5 VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month THEN 0.5 VEST OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo",
      { ipo: "2025-04-01" },
    );
    expect(firingOf(result, "evt:1")).toBe("2025-07-15");
    expect(result.dead).toEqual([]);
    expect(projected).toEqual(direct);
  });

  it("measures from the gate side too when vestingStart only appears in the gate", () => {
    // Tail anchor 2025-05-15, so the gate opens 2025-06-15. An ipo on 2025-03-01
    // clears the head's gate (2025-02-15) but not the tail's, so a reload that
    // read the grant start would fire where evaluate reports the hold dead.
    const dsl =
      "0.5 VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month THEN 0.5 VEST OVER 4 months EVERY 1 month CLIFF EVENT ipo AFTER vestingStart + 1 month";
    const early = reload(dsl, { ipo: "2025-03-01" });
    expect(firingOf(early.result, "evt:1")).toBeUndefined();
    expect(early.result.dead.length).toBeGreaterThan(0);
    expect(early.projected).toEqual(early.direct);

    const late = reload(dsl, { ipo: "2025-07-01" });
    expect(firingOf(late.result, "evt:1")).toBe("2025-07-01");
    expect(late.projected).toEqual(late.direct);
  });
});

describe("a vestingStart-relative cliff on a contingent start", () => {
  const DSL =
    "VEST FROM EVENT spinoff OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo";

  it("waits on the start without evaluating the cliff while the start is unknown", () => {
    const artifact = persist(DSL);
    expect(artifact.runtime.startDate).toBe(CONTINGENT_START_SENTINEL);
    const result = rehydratePersisted(artifact, ctx({ ipo: "2025-04-01" }));
    expect(firingOf(result, "evt:1")).toBeUndefined();
    expect(result.dead).toEqual([]);
    const named = JSON.stringify(result.pending);
    expect(named).toContain("spinoff");
    expect(named).not.toContain("vestingStart");
  });

  it("resolves the cliff from the re-derived start once the start fires", () => {
    const { result, projected, direct } = reload(DSL, {
      spinoff: "2025-03-01",
      ipo: "2025-04-01",
    });
    expect(result.startToApply).toEqual({ date: "2025-03-01" });
    expect(firingOf(result, "evt:1")).toBe("2025-05-01");
    expect(projected).toEqual(direct);
  });
});

describe("synthetic ids for vestingStart-relative recipes are per statement", () => {
  it("persists identical cliff text on two PLUS statements under two ids", () => {
    const { artifact, result, projected, direct } = reload(
      "0.5 VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo PLUS 0.5 VEST FROM DATE 2025-05-15 OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo",
      { ipo: "2025-04-01" },
    );
    const [first, second] = conditionIds(artifact);
    expect(first).toMatch(/^evt:\d+$/);
    expect(second).toMatch(/^evt:\d+$/);
    expect(first).not.toBe(second);
    expect(Object.keys(artifact.sidecar?.vestlang ?? {}).sort()).toEqual(
      [first, second].sort(),
    );

    // The first statement's gate closed on 2025-03-15, before the ipo.
    expect(firingOf(result, first!)).toBeUndefined();
    expect(result.dead.length).toBeGreaterThan(0);
    expect(firingOf(result, second!)).toBe("2025-07-15");
    expect(projected).toEqual(direct);
  });

  it("holds a later THEN segment to its own cliff date instead of an earlier segment's", () => {
    const dsl =
      "0.5 VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month THEN 0.25 VEST OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo THEN 0.25 VEST OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo";
    const { resolvesTo } = evaluateProgram(
      normalizeProgram(parse(dsl)),
      ctx({ ipo: "2025-02-01" }),
    );
    expect(resolvesTo.status).toBe("template");
    if (resolvesTo.status !== "template") return;

    const held = resolvesTo.template.statements
      .map((s) => s.event_condition?.event_id)
      .filter((id) => id !== undefined);
    expect(held).toHaveLength(2);
    expect(new Set(held).size).toBe(2);

    // The third segment starts 2025-09-15, so its cliff is 2025-11-15: nothing on
    // 2025-10-15, then two months' worth (2 × 25) in one lump.
    const third = dated(resolvesTo.installments).filter(
      (i) => i.date >= "2025-09-15",
    );
    expect(third.find((i) => i.date === "2025-10-15")).toBeUndefined();
    expect(third.find((i) => i.date === "2025-11-15")?.amount).toBe(50);
  });

  it("still shares one id for a recipe that doesn't mention vestingStart", () => {
    const artifact = persist(
      "0.5 VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF LATER OF (EVENT a, EVENT b) PLUS 0.5 VEST FROM DATE 2025-05-15 OVER 4 months EVERY 1 month CLIFF LATER OF (EVENT a, EVENT b)",
    );
    const [first, second] = conditionIds(artifact);
    expect(first).toMatch(/^evt:\d+$/);
    expect(second).toBe(first);
    expect(Object.keys(artifact.sidecar?.vestlang ?? {})).toEqual([first]);
  });
});

describe("refusing a damaged vestingStart-relative artifact", () => {
  const refuses = (fn: () => unknown, eventId: string) => {
    let thrown: unknown;
    try {
      fn();
    } catch (e) {
      thrown = e;
    }
    expect(isRehydrateDefinitionError(thrown)).toBe(true);
    if (isRehydrateDefinitionError(thrown))
      expect(thrown.event_id).toBe(eventId);
  };

  it("refuses a start recipe that mentions vestingStart", () => {
    const artifact = persist(
      "VEST FROM EVENT spinoff OVER 4 months EVERY 1 month",
    );
    const sourceMap = {
      "evt:start": { definition: "EVENT vestingStart +1 months" },
    };
    refuses(
      () => rehydrate(artifact.template, sourceMap, artifact.runtime, ctx({})),
      "evt:start",
    );
  });

  it("refuses garbage in a numbered condition recipe", () => {
    const artifact = persist(MONTH_GRID);
    const sourceMap = { "evt:1": { definition: "NOT A RECIPE ((" } };
    refuses(
      () =>
        rehydrate(
          artifact.template,
          sourceMap,
          artifact.runtime,
          ctx({ ipo: "2025-02-01" }),
        ),
      "evt:1",
    );
  });

  it("refuses one vestingStart-relative id held by two statements", () => {
    const artifact = persist(
      "0.5 VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month THEN 0.5 VEST OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo",
    );
    // Hand-edit: point the head at the tail's id too.
    const statements = artifact.template.statements.map((s) => ({
      ...s,
      event_condition: { event_id: "evt:1" },
    }));
    refuses(
      () =>
        rehydrate(
          { ...artifact.template, statements },
          artifact.sidecar!.vestlang,
          artifact.runtime,
          ctx({ ipo: "2025-02-01" }),
        ),
      "evt:1",
    );
  });

  it("refuses a bare condition id that parses as something other than that event", () => {
    const artifact = persist(
      "VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF EVENT ipo",
    );
    const statements = artifact.template.statements.map((s) => ({
      ...s,
      event_condition: { event_id: "vestingStart" },
    }));
    refuses(
      () =>
        rehydrate(
          { ...artifact.template, statements },
          {},
          artifact.runtime,
          ctx({}),
        ),
      "vestingStart",
    );
  });
});
