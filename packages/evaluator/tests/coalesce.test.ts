import { describe, it, expect } from "vitest";
import type { Installment } from "@vestlang/types";
import {
  coalesceAtGrantDate,
  foldSameDateInstallments,
  type CoalesceRow,
} from "../src/coalesce.js";

const sumAmounts = (xs: Installment[]): number =>
  xs.reduce((a, x) => a + x.amount, 0);

// `toStrictEqual` throughout: a bare line must have no `scheduled` key at all, and
// `toEqual` would let `scheduled: undefined` through.
describe("coalesceAtGrantDate", () => {
  const GRANT = "2025-01-01";

  it("sums the grant-date rows into one line placed first", () => {
    const rows: CoalesceRow[] = [
      { date: "2025-02-01", amount: 7, statementOrder: 1, occurrence: 2 },
      { date: GRANT, amount: 10, statementOrder: 2, occurrence: 1 },
      { date: GRANT, amount: 5, statementOrder: 1, occurrence: 1 },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: GRANT, amount: 15 },
      { date: "2025-02-01", amount: 7 },
    ]);
  });

  it("leaves rows on other dates unmerged and drops any list they carried", () => {
    const rows: CoalesceRow[] = [
      {
        date: "2025-02-01",
        amount: 7,
        scheduled: [{ scheduledDate: "2024-12-01", amount: 7 }],
      },
      { date: "2025-02-01", amount: 3 },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: "2025-02-01", amount: 7 },
      { date: "2025-02-01", amount: 3 },
    ]);
  });

  it("orders same-date rows by statement order", () => {
    // Occurrence runs the other way, so it can't stand in for statement order.
    const rows: CoalesceRow[] = [
      { date: "2025-02-01", amount: 20, statementOrder: 2, occurrence: 2 },
      { date: "2025-02-01", amount: 30, statementOrder: 3, occurrence: 1 },
      { date: "2025-02-01", amount: 10, statementOrder: 1, occurrence: 3 },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: "2025-02-01", amount: 10 },
      { date: "2025-02-01", amount: 20 },
      { date: "2025-02-01", amount: 30 },
    ]);
  });

  it("orders same-date rows of one statement by occurrence", () => {
    const rows: CoalesceRow[] = [
      { date: "2025-02-01", amount: 20, statementOrder: 1, occurrence: 1 },
      { date: "2025-02-01", amount: 30, statementOrder: 1, occurrence: 2 },
      { date: "2025-02-01", amount: 10, statementOrder: 1, occurrence: 0 },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: "2025-02-01", amount: 10 },
      { date: "2025-02-01", amount: 20 },
      { date: "2025-02-01", amount: 30 },
    ]);
  });

  it("puts a row with no occurrence ahead of occurrence 1", () => {
    const rows: CoalesceRow[] = [
      { date: "2025-02-01", amount: 20, statementOrder: 1, occurrence: 1 },
      { date: "2025-02-01", amount: 10, statementOrder: 1 },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: "2025-02-01", amount: 10 },
      { date: "2025-02-01", amount: 20 },
    ]);
  });

  it("puts date ahead of statement order and occurrence", () => {
    const rows: CoalesceRow[] = [
      { date: "2025-04-01", amount: 3, statementOrder: 1, occurrence: 1 },
      { date: "2025-02-01", amount: 1, statementOrder: 3, occurrence: 3 },
      { date: "2025-03-01", amount: 2, statementOrder: 2, occurrence: 2 },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: "2025-02-01", amount: 1 },
      { date: "2025-03-01", amount: 2 },
      { date: "2025-04-01", amount: 3 },
    ]);
  });

  it("sorts by date when rows carry no ordering keys", () => {
    const rows: CoalesceRow[] = [
      { date: "2025-03-01", amount: 2 },
      { date: "2025-04-01", amount: 3 },
      { date: "2025-02-01", amount: 1 },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: "2025-02-01", amount: 1 },
      { date: "2025-03-01", amount: 2 },
      { date: "2025-04-01", amount: 3 },
    ]);
  });

  it("only date-orders the rows when there is no grant date", () => {
    const rows: CoalesceRow[] = [
      { date: "2025-02-01", amount: 7 },
      {
        date: GRANT,
        amount: 10,
        scheduled: [{ scheduledDate: "2024-12-01", amount: 10 }],
      },
      { date: GRANT, amount: 5 },
    ];
    expect(coalesceAtGrantDate(rows, undefined)).toStrictEqual([
      { date: GRANT, amount: 10 },
      { date: GRANT, amount: 5 },
      { date: "2025-02-01", amount: 7 },
    ]);
  });

  it("joins the pulled-forward positions in scheduled-date order", () => {
    // Two statements whose lists interleave, so appending one to the other is out
    // of order. The third row vested on the grant date natively and has no list.
    const rows: CoalesceRow[] = [
      { date: GRANT, amount: 4, statementOrder: 3 },
      {
        date: GRANT,
        amount: 5,
        statementOrder: 2,
        scheduled: [
          { scheduledDate: "2024-10-01", amount: 2 },
          { scheduledDate: "2024-12-01", amount: 3 },
        ],
      },
      {
        date: GRANT,
        amount: 17,
        statementOrder: 1,
        scheduled: [
          { scheduledDate: "2024-11-01", amount: 8 },
          { scheduledDate: GRANT, amount: 9 },
        ],
      },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      {
        date: GRANT,
        amount: 26,
        scheduled: [
          { scheduledDate: "2024-10-01", amount: 2 },
          { scheduledDate: "2024-11-01", amount: 8 },
          { scheduledDate: "2024-12-01", amount: 3 },
          { scheduledDate: GRANT, amount: 9 },
          { scheduledDate: GRANT, amount: 4 },
        ],
      },
    ]);
  });

  it("omits the list when every grant-date position is native to that date", () => {
    const rows: CoalesceRow[] = [
      { date: GRANT, amount: 10 },
      {
        date: GRANT,
        amount: 5,
        scheduled: [{ scheduledDate: GRANT, amount: 5 }],
      },
    ];
    expect(coalesceAtGrantDate(rows, GRANT)).toStrictEqual([
      { date: GRANT, amount: 15 },
    ]);
  });

  it("returns nothing for no rows", () => {
    expect(coalesceAtGrantDate([], GRANT)).toStrictEqual([]);
    expect(coalesceAtGrantDate([], undefined)).toStrictEqual([]);
  });
});

describe("foldSameDateInstallments", () => {
  // A mixed stream: same-date RESOLVED duplicates (a later one appearing after a
  // symbolic row), plus an UNRESOLVED and an IMPOSSIBLE row to leave in place.
  const mixed: Installment[] = [
    { state: "RESOLVED", amount: 8, date: "2025-02-01" },
    { state: "RESOLVED", amount: 8, date: "2025-02-01" },
    { state: "RESOLVED", amount: 9, date: "2025-03-01" },
    {
      state: "UNRESOLVED",
      amount: 50,
      symbolicDate: { type: "UNRESOLVED_VESTING_START" },
    },
    { state: "RESOLVED", amount: 8, date: "2025-03-01" },
    { state: "IMPOSSIBLE", amount: 5 },
    { state: "RESOLVED", amount: 3, date: "2025-04-01" },
  ];

  it("merges same-date RESOLVED rows into one and passes symbolic rows through in place", () => {
    // The 2025-03-01 duplicate that trails the UNRESOLVED row still merges up into
    // the first-seen 2025-03-01 (9 + 8 = 17); the symbolic rows keep their slots.
    expect(foldSameDateInstallments(mixed)).toEqual([
      { state: "RESOLVED", amount: 16, date: "2025-02-01" },
      { state: "RESOLVED", amount: 17, date: "2025-03-01" },
      {
        state: "UNRESOLVED",
        amount: 50,
        symbolicDate: { type: "UNRESOLVED_VESTING_START" },
      },
      { state: "IMPOSSIBLE", amount: 5 },
      { state: "RESOLVED", amount: 3, date: "2025-04-01" },
    ]);
  });

  it("conserves the stream total", () => {
    expect(sumAmounts(foldSameDateInstallments(mixed))).toBe(sumAmounts(mixed));
  });

  it("does not mutate the input array or its installments", () => {
    const before = structuredClone(mixed);
    foldSameDateInstallments(mixed);
    expect(mixed).toEqual(before);
  });

  it("is a no-op on an already one-per-date stream", () => {
    const distinct: Installment[] = [
      { state: "RESOLVED", amount: 10, date: "2025-02-01" },
      { state: "RESOLVED", amount: 10, date: "2025-03-01" },
    ];
    expect(foldSameDateInstallments(distinct)).toEqual(distinct);
  });
});
