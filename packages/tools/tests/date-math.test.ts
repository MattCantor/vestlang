import { describe, it, expect } from "vitest";
import {
  addPeriod,
  dateDiff,
  monthsBetween,
  resolveVestingDay,
} from "../src/date-math.js";

describe("addPeriod", () => {
  it("adds months with day clamping (leap year)", () => {
    const r = addPeriod("2024-01-31", 1, "months", "LAST_DAY_OF_MONTH");
    expect(r).toBe("2024-02-29");
  });

  it("adds months with day clamping (non-leap year)", () => {
    const r = addPeriod("2023-01-31", 1, "months", "LAST_DAY_OF_MONTH");
    expect(r).toBe("2023-02-28");
  });

  it("adds years", () => {
    const r = addPeriod("2025-01-15", 4, "years", "VESTING_START_DAY");
    expect(r).toBe("2029-01-15");
  });

  it("adds weeks as 7 × days", () => {
    const r = addPeriod("2025-01-01", 2, "weeks", "VESTING_START_DAY");
    expect(r).toBe("2025-01-15");
  });

  it("subtracts via negative length", () => {
    const r = addPeriod("2025-06-15", -3, "months", "VESTING_START_DAY");
    expect(r).toBe("2025-03-15");
  });
});

describe("addPeriod — year range", () => {
  it("keeps a sub-100 year instead of shifting it ~+1900", () => {
    expect(addPeriod("0050-06-15", 1, "months", "VESTING_START_DAY")).toBe(
      "0050-07-15",
    );
  });

  it("throws cleanly instead of emitting a malformed date past 9999", () => {
    expect(() =>
      addPeriod("9999-12-31", 1, "years", "VESTING_START_DAY"),
    ).toThrow(/range/);
  });

  // A day/week count big enough to overflow Date's internal range used to slip
  // past the year guard and surface as "0NaN-NaN-NaN". The days and weeks paths
  // must reject just as cleanly as years does.
  it("throws cleanly on a day count that overflows, not a NaN date", () => {
    const rule = "VESTING_START_DAY" as const;
    expect(() => addPeriod("2025-01-01", 300_000_000, "days", rule)).toThrow(
      /range/,
    );
    expect(() =>
      addPeriod("2025-01-01", Number.MAX_SAFE_INTEGER, "days", rule),
    ).toThrow(/range/);
    expect(() => addPeriod("2025-01-01", 50_000_000, "weeks", rule)).toThrow(
      /range/,
    );
  });
});

describe("monthsBetween", () => {
  // The defining property: monthsBetween inverts addPeriod(…, MONTHS) under the
  // default day-of-month rule, exactly, both directions, whatever clamp policy
  // the engine's month stepper uses.
  it("inverts addPeriod(MONTHS) exactly: k months → k rem 0", () => {
    const anchors = [
      "2025-01-31", // Jan-31: every monthly landing clamps in short months
      "2024-02-29", // leap-day anchor
      "2024-01-31", // Jan-31 in a leap year
      "2025-01-15", // ordinary mid-month day
      "2025-01-30", // Jan-30: clamps in Feb but not elsewhere
      "2025-04-30", // Apr-30: a 30-day month-end
    ] as const;
    for (const anchor of anchors) {
      for (let k = 0; k <= 24; k++) {
        const forward = addPeriod(anchor, k, "months", "VESTING_START_DAY");
        expect(monthsBetween(anchor, forward)).toEqual({
          diff: k,
          remainderDays: 0,
        });
      }
      // Reverse from k=1 (k=0 would assert -0, which toEqual treats as distinct
      // from the +0 diff returns).
      for (let k = 1; k <= 24; k++) {
        const backward = addPeriod(anchor, -k, "months", "VESTING_START_DAY");
        expect(monthsBetween(anchor, backward)).toEqual({
          diff: -k,
          remainderDays: 0,
        });
      }
    }
  });

  // A one-month step from Jan 31 lands on Feb's last day, so reaching that day
  // completes the month.
  it("credits a forward month-end clamp as a full month", () => {
    expect(monthsBetween("2024-01-31", "2024-02-29").diff).toBe(1); // leap
    expect(monthsBetween("2023-01-31", "2023-02-28").diff).toBe(1); // non-leap
  });

  describe("signed direction, asymmetric at the clamp", () => {
    it("returns a negative diff for a backward whole-month span", () => {
      expect(monthsBetween("2025-04-15", "2025-01-15").diff).toBe(-3);
    });

    it("is sign-symmetric when no endpoint hits a clamp (day ≤ 28)", () => {
      expect(monthsBetween("2025-01-15", "2025-04-15").diff).toBe(3);
      expect(monthsBetween("2025-04-15", "2025-01-15").diff).toBe(-3);
    });

    it("is asymmetric across a clamp pair", () => {
      // Forward, the Feb-29 landing counts as a whole month from Jan 31.
      expect(monthsBetween("2024-01-31", "2024-02-29")).toEqual({
        diff: 1,
        remainderDays: 0,
      });
      // Backward, a one-month step from Feb 29 lands on Jan 29, past Jan 31, so
      // Feb 29 → Jan 31 is short of a whole month: 0 months, 29 days back.
      expect(monthsBetween("2024-02-29", "2024-01-31")).toEqual({
        diff: 0,
        remainderDays: -29,
      });
    });
  });

  describe("remainder days, signed", () => {
    it("forward non-whole span", () => {
      expect(monthsBetween("2024-01-15", "2024-02-20")).toEqual({
        diff: 1,
        remainderDays: 5,
      });
    });

    it("backward non-whole span", () => {
      expect(monthsBetween("2025-01-15", "2024-12-10")).toEqual({
        diff: -1,
        remainderDays: -5,
      });
    });
  });

  it("is zero months, zero days for the same date", () => {
    expect(monthsBetween("2025-01-15", "2025-01-15")).toEqual({
      diff: 0,
      remainderDays: 0,
    });
  });

  // A whole month from Jan 31 is Feb 29, so Feb 10 falls short of it: 0 months and
  // 10 days, not 1 month with a negative remainder.
  it("forward partial month under a month-end clamp: Jan 31 → Feb 10 is 0 months, 10 days", () => {
    expect(monthsBetween("2024-01-31", "2024-02-10")).toEqual({
      diff: 0,
      remainderDays: 10,
    });
  });
});

// The whole-month arithmetic is covered by the monthsBetween cases above. These
// guard the wrapper: the days/months dispatch and the snake_case reshaping.
describe("dateDiff — dispatch and response shaping", () => {
  it("days case returns just { diff }, with no remainder_days key", () => {
    expect(dateDiff("2025-01-01", "2025-01-15", "days")).toEqual({ diff: 14 });
  });

  it("days case is signed — negative when to < from", () => {
    expect(dateDiff("2025-01-31", "2025-01-01", "days")).toEqual({ diff: -30 });
  });

  it("reshapes remainderDays into snake_case remainder_days", () => {
    // Forward whole, forward partial, backward partial.
    expect(dateDiff("2025-01-31", "2025-02-28", "months")).toEqual({
      diff: 1,
      remainder_days: 0,
    });
    expect(dateDiff("2025-01-15", "2025-04-20", "months")).toEqual({
      diff: 3,
      remainder_days: 5,
    });
    expect(dateDiff("2025-01-15", "2024-12-10", "months")).toEqual({
      diff: -1,
      remainder_days: -5,
    });
  });

  it("handles a multi-year month span", () => {
    expect(dateDiff("2024-02-29", "2025-02-28", "months")).toEqual({
      diff: 12,
      remainder_days: 0,
    });
  });
});

describe("resolveVestingDay", () => {
  it("snaps Feb to the month end under LAST_DAY_OF_MONTH (non-leap)", () => {
    expect(resolveVestingDay("2026-02-15", "LAST_DAY_OF_MONTH")).toBe(
      "2026-02-28",
    );
  });

  it("snaps Feb to the month end under LAST_DAY_OF_MONTH (leap)", () => {
    expect(resolveVestingDay("2024-02-15", "LAST_DAY_OF_MONTH")).toBe(
      "2024-02-29",
    );
  });

  it("pins to the 1st under FIRST_DAY_OF_MONTH regardless of input day", () => {
    expect(resolveVestingDay("2025-03-07", "FIRST_DAY_OF_MONTH")).toBe(
      "2025-03-01",
    );
  });

  it("preserves input day under VESTING_START_DAY rule when in range", () => {
    expect(resolveVestingDay("2025-03-20", "VESTING_START_DAY")).toBe(
      "2025-03-20",
    );
  });

  // VESTING_START_DAY_MINUS_ONE subtracts a calendar day after clamping, so a
  // 1st-of-month input crosses the month (and a January 1st input the year) —
  // the one rule that doesn't stay in the input's month.
  it("crosses to the prior month under MINUS_ONE for a 1st-of-month input", () => {
    expect(resolveVestingDay("2026-02-01", "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2026-01-31",
    );
  });

  it("crosses to the prior year under MINUS_ONE for a January 1st input", () => {
    expect(resolveVestingDay("2026-01-01", "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2025-12-31",
    );
  });

  it("stays in month under MINUS_ONE for a mid-month input", () => {
    expect(resolveVestingDay("2026-02-15", "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2026-02-14",
    );
  });
});
