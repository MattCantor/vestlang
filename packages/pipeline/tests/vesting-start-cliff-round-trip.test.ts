import { describe, it, expect } from "vitest";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import { evaluateProgram } from "@vestlang/evaluator";
import type { Installment, ResolvedInstallment } from "@vestlang/types";
import { runPersist, runRehydrate } from "../src/persist.js";

// Every storable held cliff that mentions `vestingStart` should survive
// persist → rehydrate and project what a direct evaluate projects. The sweep
// crosses each cliff shape with a day and a month grid, and with head and THEN-tail
// position (the tail starts 2025-05-15 on both grids, four months after the head).

const GRANT_DATE = "2025-01-15";
const SHARES = 400;

const GRIDS = {
  days: "OVER 120 days EVERY 30 days",
  months: "OVER 4 months EVERY 1 month",
} as const;

// Events are picked per position so each cliff's gate is satisfied and it fires.
const CLIFFS: {
  name: string;
  cliff: string;
  head: Record<string, string>;
  tail: Record<string, string>;
}[] = [
  {
    name: "vestingStart anchor, AFTER gate",
    cliff: "vestingStart + 2 months AFTER EVENT ipo",
    head: { ipo: "2025-02-01" },
    tail: { ipo: "2025-06-01" },
  },
  {
    name: "vestingStart in the AFTER gate",
    cliff: "EVENT ipo AFTER vestingStart + 1 month",
    head: { ipo: "2025-03-01" },
    tail: { ipo: "2025-07-01" },
  },
  {
    name: "vestingStart anchor, BEFORE gate",
    cliff: "vestingStart + 2 months BEFORE EVENT ipo",
    head: { ipo: "2025-04-01" },
    tail: { ipo: "2025-08-01" },
  },
  {
    name: "vestingStart in the BEFORE gate",
    cliff: "EVENT ipo BEFORE vestingStart + 3 months",
    head: { ipo: "2025-02-01" },
    tail: { ipo: "2025-06-01" },
  },
  {
    name: "LATER OF a vestingStart time arm and an event",
    cliff: "LATER OF (vestingStart + 2 months, EVENT ipo)",
    head: { ipo: "2025-04-01" },
    tail: { ipo: "2025-08-01" },
  },
  {
    name: "LATER OF a gated vestingStart arm and an event",
    cliff: "LATER OF (vestingStart + 2 months AFTER EVENT a, EVENT b)",
    head: { a: "2025-02-01", b: "2025-04-01" },
    tail: { a: "2025-06-01", b: "2025-08-01" },
  },
];

const dslFor = (
  cliff: string,
  grid: string,
  position: "head" | "tail",
): string =>
  position === "head"
    ? `VEST FROM DATE 2025-01-15 ${grid} CLIFF ${cliff}`
    : `0.5 VEST FROM DATE 2025-01-15 ${grid} THEN 0.5 VEST ${grid} CLIFF ${cliff}`;

const dated = (installments: readonly Installment[]) =>
  installments
    .filter((i): i is ResolvedInstallment => i.state === "RESOLVED")
    .map((i) => ({ date: i.date, amount: i.amount }));

describe("persist → rehydrate round trip for vestingStart-relative held cliffs", () => {
  for (const { name, cliff, head, tail } of CLIFFS) {
    for (const [gridName, grid] of Object.entries(GRIDS)) {
      for (const position of ["head", "tail"] as const) {
        const events = position === "head" ? head : tail;
        const dsl = dslFor(cliff, grid, position);

        it(`${name}, ${gridName} grid, ${position}`, () => {
          const persisted = runPersist({
            dsl,
            grant_date: GRANT_DATE,
            grant_quantity: SHARES,
          });
          // Every shape here is storable today; if one stops being, this names it.
          if (!persisted.ok) throw new Error(persisted.error.message);

          const reloaded = runRehydrate({
            artifact: persisted.artifact,
            grant_quantity: SHARES,
            events,
          });
          if (!reloaded.ok) throw new Error(reloaded.error.message);

          const direct = dated(
            evaluateProgram(normalizeProgram(parse(dsl)), {
              grantDate: GRANT_DATE,
              grantQuantity: SHARES,
              events,
            }).resolvesTo.installments,
          );
          expect(reloaded.projection).toEqual(direct);
          expect(reloaded.projection.reduce((n, i) => n + i.amount, 0)).toBe(
            SHARES,
          );
          expect(reloaded.dead).toEqual([]);
        });
      }
    }
  }
});
