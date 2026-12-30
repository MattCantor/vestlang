// The allocator orders events by its own rule before it hands out shares, and the
// evaluator orders the resulting rows by a separate copy of that rule before it
// displays them. If the two differed, rows would be shown in a different order from
// the one their shares were allocated in, so they have to agree.

import { describe, it, expect } from "vitest";
import { allocateWithProvenance, type RawEvent } from "@vestlang/vesting-math";
import { coalesceAtGrantDate, type CoalesceRow } from "../src/coalesce.js";

// Before every row, so nothing is folded onto it or summed into one line.
const GRANT = "2025-01-01";
const TOTAL = 100;

// Listed backwards, because a sort that ignored a key would leave tied rows in the
// order they arrived. Each amount is different, so it says which row is which.
const rows: Required<Omit<CoalesceRow, "scheduled">>[] = [
  { date: "2025-03-01", amount: 30, statementOrder: 1, occurrence: 3 },
  { date: "2025-02-01", amount: 20, statementOrder: 2, occurrence: 1 },
  { date: "2025-02-01", amount: 10, statementOrder: 1, occurrence: 2 },
  { date: "2025-02-01", amount: 40, statementOrder: 1, occurrence: 0 },
];

// The cliff lump leads its statement, and statement 1 comes before statement 2 even
// though its occurrence is the higher one.
const expected = [
  { date: "2025-02-01", amount: 40 },
  { date: "2025-02-01", amount: 10 },
  { date: "2025-02-01", amount: 20 },
  { date: "2025-03-01", amount: 30 },
];

describe("the allocator and the evaluator order rows the same way", () => {
  it("agrees on rows that tie on date and on statement order", () => {
    // Each fraction is a whole number of shares out of TOTAL, so an event gets the
    // same amount wherever it lands in the order.
    const events: RawEvent[] = rows.map(({ amount, ...keys }) => ({
      ...keys,
      fractionOfGrant: {
        numerator: BigInt(amount),
        denominator: BigInt(TOTAL),
      },
    }));
    const allocated = allocateWithProvenance(
      events,
      TOTAL,
      GRANT,
    ).contributions.map(({ date, amount }) => ({ date, amount }));

    expect(allocated).toEqual(expected);
    expect(coalesceAtGrantDate(rows, GRANT)).toEqual(allocated);
  });
});
