// How a statement that can't vest yet divides its shares among the installments it
// lists: an even split, rounded down as a running total, with a row only where at
// least one share lands. Each case runs a whole program through `evaluateProgram`.

import { describe, it, expect } from "vitest";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import type { Installment } from "@vestlang/types";
import { evaluateProgram } from "../src/index";

const resolve = (program: string, grantQuantity: number) =>
  evaluateProgram(normalizeProgram(parse(program)), {
    grantDate: "2025-01-01",
    events: {},
    vesting_day_of_month: "VESTING_START_DAY",
    grantQuantity,
  }).resolvesTo;

const afterStart = (steps: number, amount: number): Installment => ({
  state: "UNRESOLVED",
  amount,
  symbolicDate: { type: "START_PLUS", unit: "MONTHS", steps },
});

// The later of a known date and an event that hasn't happened: the installments are
// counted from whatever the start turns out to be.
const HALF_SETTLED = "VEST FROM LATER OF(DATE 2026-01-01, EVENT ipo) ";

describe("a start that is half settled", () => {
  it("spreads the remainder over the installments", () => {
    // Running totals of 100 shares over six: 16, 33, 50, 66, 83, 100.
    expect(
      resolve(HALF_SETTLED + "OVER 6 months EVERY 1 month", 100).installments,
    ).toStrictEqual([
      afterStart(1, 16),
      afterStart(2, 17),
      afterStart(3, 17),
      afterStart(4, 16),
      afterStart(5, 17),
      afterStart(6, 17),
    ]);
  });

  it("stays exact for the largest grant a number can hold", () => {
    // The running total times the installment number is far past what a number
    // holds exactly, so the expected amounts are worked out in BigInt.
    const shares = 9007199254740991n;
    const expected = [1n, 2n, 3n, 4n, 5n, 6n, 7n].map((k) =>
      afterStart(
        Number(k),
        Number((shares * k) / 7n - (shares * (k - 1n)) / 7n),
      ),
    );

    const { installments } = resolve(
      HALF_SETTLED + "OVER 7 months EVERY 1 month",
      Number.MAX_SAFE_INTEGER,
    );

    expect(installments).toStrictEqual(expected);
    expect(installments.reduce((sum, row) => sum + row.amount, 0)).toBe(
      Number.MAX_SAFE_INTEGER,
    );
  });
});

describe("a cliff that can never be met", () => {
  it("lists a row only for the months that would have had a share", () => {
    expect(
      resolve(
        "VEST FROM DATE 2025-01-01 OVER 4 months EVERY 1 month " +
          "CLIFF DATE 2025-06-01 BEFORE DATE 2025-03-01",
        2,
      ).installments,
    ).toStrictEqual([
      { state: "IMPOSSIBLE", amount: 1 },
      { state: "IMPOSSIBLE", amount: 1 },
    ]);
  });
});

// Two shares: half the grant is dated and takes one, and the two waiting quarters
// have one between them. The running total only reaches a whole share at the second
// quarter, so the first one, waiting on `ipo`, has none.
describe("a waiting statement with no shares of its own", () => {
  const DATED = "0.5 VEST FROM DATE 2025-01-01 OVER 1 month EVERY 1 month ";
  // Part of this cliff is a date that can't happen, the other part an event that
  // could.
  const LAST_QUARTER =
    "PLUS 0.25 VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month " +
    "CLIFF EARLIER OF(DATE 2025-06-01 BEFORE DATE 2025-03-01, EVENT sale)";

  const expectOnlyTheOthersListed = (program: string, status: string) => {
    const result = resolve(program, 2);
    expect(result.status).toBe(status);
    expect(result.installments).toStrictEqual([
      { state: "RESOLVED", amount: 1, date: "2025-02-01" },
      {
        state: "UNRESOLVED",
        amount: 1,
        symbolicDate: { type: "UNRESOLVED_CLIFF", date: "2025-03-01" },
      },
    ]);
    return result;
  };

  it("held by an event cliff: no rows, but still pending on the event", () => {
    const result = expectOnlyTheOthersListed(
      DATED +
        "PLUS 0.25 VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month " +
        "CLIFF EVENT ipo " +
        LAST_QUARTER,
      "unresolved",
    );
    expect(result).toHaveProperty(
      "pending",
      expect.arrayContaining([
        { type: "EVENT_NOT_YET_OCCURRED", event: "ipo" },
      ]),
    );
  });

  it("start half settled: no rows, but still pending on the event", () => {
    // This quarter doesn't start on the same day as the others, and one template
    // holds one start, so the verdict is a list of installments instead.
    const result = expectOnlyTheOthersListed(
      DATED +
        "PLUS 0.25 VEST FROM LATER OF(DATE 2026-01-01, EVENT ipo) " +
        "OVER 2 months EVERY 1 month " +
        LAST_QUARTER,
      "events-only",
    );
    expect(result).toHaveProperty(
      "pending",
      expect.arrayContaining([
        expect.objectContaining({
          type: "EVENT_NOT_YET_OCCURRED",
          event: "ipo",
        }),
      ]),
    );
  });
});
