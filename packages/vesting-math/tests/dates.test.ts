import type { OCFDate } from "@open-captable/ocf-types";
import { describe, it, expect } from "vitest";
import {
  addMonthsRule,
  addDays,
  addPeriod,
  lt,
  gt,
  eq,
  laterOf,
} from "../src/dates";

// Day-of-month + overflow cases mirror evaluator/tests/time.addMonths.test.ts,
// with the day-of-month policy passed as a plain argument.
describe("addMonthsRule — LAST_DAY_OF_MONTH", () => {
  it("Jan 31 +1mo -> Feb last day (leap year)", () => {
    expect(addMonthsRule("2024-01-31", 1, "LAST_DAY_OF_MONTH")).toBe(
      "2024-02-29",
    );
  });

  it("non-leap year clamps to Feb 28", () => {
    expect(addMonthsRule("2023-01-31", 1, "LAST_DAY_OF_MONTH")).toBe(
      "2023-02-28",
    );
  });
});

describe("addMonthsRule — VESTING_START_DAY", () => {
  it("keep original day (31) but clamp to April 30", () => {
    expect(addMonthsRule("2024-03-31", 1, "VESTING_START_DAY")).toBe(
      "2024-04-30",
    );
  });

  it("original day 30 -> Feb clamps to 29 (leap)", () => {
    expect(addMonthsRule("2024-01-30", 1, "VESTING_START_DAY")).toBe(
      "2024-02-29",
    );
  });

  it("original day 30 -> Feb clamps to 28 (non-leap)", () => {
    expect(addMonthsRule("2023-01-30", 1, "VESTING_START_DAY")).toBe(
      "2023-02-28",
    );
  });

  it("defaults to VESTING_START_DAY policy when omitted", () => {
    expect(addMonthsRule("2024-03-31", 1)).toBe("2024-04-30");
  });
});

describe("addMonthsRule — origin carries the day-of-month across a clamp", () => {
  // When a chain hands off on a short month the cursor gets clamped (Jan 31 + 1mo
  // is Feb 28). Stepping further from that Feb 28 would normally stick on the 28th.
  // Passing the chain's first date (Jan 31) as the origin tells the stepper which
  // day to aim for, so the schedule springs back to the 31st where it fits.
  it("steps from Feb 28 but lands on Mar 31 when origin is Jan 31", () => {
    expect(
      addMonthsRule("2025-02-28", 1, "VESTING_START_DAY", "2025-01-31"),
    ).toBe("2025-03-31");
  });

  it("clamps the origin day to April's last day (30)", () => {
    expect(
      addMonthsRule("2025-02-28", 2, "VESTING_START_DAY", "2025-01-31"),
    ).toBe("2025-04-30");
  });

  it("without an origin, the day comes from the date being stepped from", () => {
    // No origin argument: Feb 28 stays the reference, so March holds the 28th.
    expect(addMonthsRule("2025-02-28", 1, "VESTING_START_DAY")).toBe(
      "2025-03-28",
    );
  });
});

describe("addMonthsRule — LAST_DAY_OF_MONTH across multi-month skips", () => {
  it("leap-day +12mo -> non-leap Feb stays month-end", () => {
    expect(addMonthsRule("2024-02-29", 12, "LAST_DAY_OF_MONTH")).toBe(
      "2025-02-28",
    );
  });

  it("skip Feb by +2 and land on Mar 31", () => {
    expect(addMonthsRule("2024-01-31", 2, "LAST_DAY_OF_MONTH")).toBe(
      "2024-03-31",
    );
  });

  it("+13 months to non-leap Feb clamps to 28", () => {
    expect(addMonthsRule("2024-01-31", 13, "LAST_DAY_OF_MONTH")).toBe(
      "2025-02-28",
    );
  });
});

// Pin each of the four OCF day-of-month policies' output through pickDay (via
// addMonthsRule). pickDay switches exhaustively over the policies with an
// assertNever default, so these cases lock the resolved day each branch produces
// and a future refactor can't quietly cross the wires. The shared Jan-31 + 1mo
// step lands in a short month, where VESTING_START_DAY (from a 31st origin) and
// LAST_DAY_OF_MONTH coincide on the month-end; the longer-month block below pulls
// the computable policies apart.
describe("addMonthsRule — pickDay per day-of-month policy", () => {
  it("VESTING_START_DAY tracks the origin's day, clamped to month end", () => {
    // Default origin: the date being stepped from. Jan 31's day-of-month (31)
    // clamps onto February.
    expect(addMonthsRule("2024-01-31", 1, "VESTING_START_DAY")).toBe(
      "2024-02-29",
    );
    // Explicit origin: the day comes from Jan 31 even when stepping from a
    // clamped Feb 28 (see the origin tests above for the full story).
    expect(
      addMonthsRule("2025-02-28", 1, "VESTING_START_DAY", "2025-01-31"),
    ).toBe("2025-03-31");
  });

  it("an unknown policy throws rather than picking a day", () => {
    expect(() => addMonthsRule("2024-01-31", 1, "MIDDLE" as never)).toThrow(
      'Unhandled case: "MIDDLE"',
    );
  });

  it("FIRST_DAY_OF_MONTH lands on the 1st across short, long and leap months", () => {
    expect(addMonthsRule("2023-01-31", 1, "FIRST_DAY_OF_MONTH")).toBe(
      "2023-02-01", // non-leap Feb
    );
    expect(addMonthsRule("2024-01-31", 1, "FIRST_DAY_OF_MONTH")).toBe(
      "2024-02-01", // leap Feb
    );
    expect(addMonthsRule("2024-03-31", 1, "FIRST_DAY_OF_MONTH")).toBe(
      "2024-04-01", // 30-day month
    );
    expect(addMonthsRule("2024-05-15", 1, "FIRST_DAY_OF_MONTH")).toBe(
      "2024-06-01", // 31-day month, mid-month start
    );
  });

  it("LAST_DAY_OF_MONTH lands on the calendar last day", () => {
    expect(addMonthsRule("2023-01-31", 1, "LAST_DAY_OF_MONTH")).toBe(
      "2023-02-28", // non-leap Feb
    );
    expect(addMonthsRule("2024-01-31", 1, "LAST_DAY_OF_MONTH")).toBe(
      "2024-02-29", // leap Feb
    );
    expect(addMonthsRule("2024-03-15", 1, "LAST_DAY_OF_MONTH")).toBe(
      "2024-04-30", // 30-day month, regardless of the start's day
    );
  });

  it("VESTING_START_DAY_MINUS_ONE clamps the anniversary, then steps back a day", () => {
    // Jan-31 monthly: the clamp happens first (Feb has no 31st), then −1 day.
    expect(addMonthsRule("2024-01-31", 1, "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2024-02-28", // leap Feb: clamp 31→29, −1 = 28
    );
    expect(addMonthsRule("2023-01-31", 1, "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2023-02-27", // non-leap Feb: clamp 31→28, −1 = 27
    );
    expect(addMonthsRule("2024-01-31", 2, "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2024-03-30", // Mar: no clamp, 31−1 = 30
    );
    expect(addMonthsRule("2024-01-31", 3, "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2024-04-29", // Apr: clamp 31→30, −1 = 29
    );
  });

  it("VESTING_START_DAY_MINUS_ONE underflows a clamped 1st to the prior month/year", () => {
    // A 1st-of-month anniversary picks day 0, which utcMidnight rolls back: into
    // the prior month within the year, and across the year boundary for January.
    expect(addMonthsRule("2025-01-01", 1, "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2025-01-31", // Feb anniversary on the 1st, −1 = day 0 → Jan 31
    );
    expect(addMonthsRule("2024-12-01", 1, "VESTING_START_DAY_MINUS_ONE")).toBe(
      "2024-12-31", // Jan-2025 anniversary on the 1st, −1 = day 0 → Dec 31 2024
    );
  });

  it("VESTING_START_DAY_MINUS_ONE threads through addPeriod's MONTHS and YEARS paths", () => {
    expect(
      addPeriod("2024-01-15", 1, "MONTHS", "VESTING_START_DAY_MINUS_ONE"),
    ).toBe("2024-02-14"); // day 15 doesn't clamp: 15−1 = 14
    expect(
      addPeriod("2024-01-15", 1, "YEARS", "VESTING_START_DAY_MINUS_ONE"),
    ).toBe("2025-01-14"); // +12mo → Jan 2025, 15−1 = 14
  });
});

describe("addDays — UTC-pure across DST boundaries", () => {
  it("simple step", () => {
    expect(addDays("2024-01-10", 5)).toBe("2024-01-15");
  });

  it("spans the spring-forward transition", () => {
    expect(addDays("2024-02-26", 14)).toBe("2024-03-11");
  });

  it("spans the fall-back transition", () => {
    expect(addDays("2024-10-27", 14)).toBe("2024-11-10");
  });

  it("large step over leap day and DST", () => {
    expect(addDays("2024-01-01", 84)).toBe("2024-03-25");
  });
});

describe("addPeriod", () => {
  it("DAYS", () => {
    expect(addPeriod("2024-01-01", 10, "DAYS")).toBe("2024-01-11");
  });

  it("MONTHS honors the day-of-month policy", () => {
    expect(addPeriod("2024-01-31", 1, "MONTHS", "LAST_DAY_OF_MONTH")).toBe(
      "2024-02-29",
    );
  });

  it("YEARS = months × 12 (with day-of-month clamping)", () => {
    expect(addPeriod("2024-02-29", 1, "YEARS")).toBe("2025-02-28");
    expect(addPeriod("2024-01-15", 2, "YEARS")).toBe("2026-01-15");
  });

  it("forwards the origin to the month stepper", () => {
    expect(
      addPeriod("2025-02-28", 1, "MONTHS", "VESTING_START_DAY", "2025-01-31"),
    ).toBe("2025-03-31");
  });
});

// `addDays` and `addMonthsRule` are what `addPeriod` steps with. Each period type
// has to reach the right one with its arguments, and its defaults, intact.
describe("addPeriod — agrees with the day and month steppers", () => {
  const POLICIES = [
    "VESTING_START_DAY",
    "FIRST_DAY_OF_MONTH",
    "LAST_DAY_OF_MONTH",
    "VESTING_START_DAY_MINUS_ONE",
  ] as const;
  const STEPS = [-13, -1, 0, 1, 2, 12];

  const ROWS: { start: OCFDate; origin: OCFDate }[] = [
    { start: "2025-02-28", origin: "2025-01-31" },
    { start: "2024-01-31", origin: "2024-01-31" },
    { start: "2024-02-29", origin: "2023-12-30" },
    { start: "2024-04-30", origin: "2024-03-31" },
    { start: "2025-01-01", origin: "2025-01-01" },
    { start: "2024-12-01", origin: "2024-11-15" },
    { start: "2024-06-15", origin: "2024-05-01" },
  ];

  it("has a row where the origin changes the answer", () => {
    const { start, origin } = ROWS[0];
    expect(addPeriod(start, 1, "MONTHS", "VESTING_START_DAY", origin)).toBe(
      "2025-03-31",
    );
    expect(addPeriod(start, 1, "MONTHS", "VESTING_START_DAY")).toBe(
      "2025-03-28",
    );
  });

  describe.each(ROWS)(
    "from $start with origin $origin",
    ({ start, origin }) => {
      it.each(STEPS)("%i units", (n) => {
        expect(addPeriod(start, n, "DAYS")).toBe(addDays(start, n));
        expect(addPeriod(start, n, "MONTHS")).toBe(addMonthsRule(start, n));
        expect(addPeriod(start, n, "YEARS")).toBe(addMonthsRule(start, 12 * n));

        for (const dom of POLICIES) {
          expect(addPeriod(start, n, "DAYS", dom, origin)).toBe(
            addDays(start, n),
          );
          expect(addPeriod(start, n, "MONTHS", dom, origin)).toBe(
            addMonthsRule(start, n, dom, origin),
          );
          expect(addPeriod(start, n, "YEARS", dom, origin)).toBe(
            addMonthsRule(start, 12 * n, dom, origin),
          );
        }
      });
    },
  );
});

describe("addPeriod — stepping over a whole segment", () => {
  // A segment ends occurrences × period units after its start, with the day taken
  // from the chain's origin. A 1-occurrence monthly segment from Feb 28 with the
  // chain origin on Jan 31 ends on Mar 31, not Mar 28.
  it("carries the chain origin through a segment hop", () => {
    expect(
      addPeriod(
        "2025-02-28",
        1 * 1,
        "MONTHS",
        "VESTING_START_DAY",
        "2025-01-31",
      ),
    ).toBe("2025-03-31");
  });

  it("defaults the origin to the start when omitted", () => {
    expect(addPeriod("2025-02-28", 1 * 1, "MONTHS")).toBe("2025-03-28");
  });
});

describe("year range — sub-100 preserved, out-of-range rejected", () => {
  // The month path used to rebuild dates via Date.UTC(year, …), which remaps
  // years 0–99 to 1900–1999. Component-based building keeps the year verbatim.
  it("sub-100 year is not shifted by ~+1900 in the month path", () => {
    expect(addMonthsRule("0050-06-15", 1)).toBe("0050-07-15");
    expect(addPeriod("0050-01-15", 1, "MONTHS")).toBe("0050-02-15");
  });

  it("sub-100 year survives the day path too", () => {
    expect(addDays("0050-06-15", 1)).toBe("0050-06-16");
  });

  it("rejects arithmetic that overflows past year 9999", () => {
    expect(() => addPeriod("9999-12-31", 1, "YEARS")).toThrow(/range/);
    expect(() => addMonthsRule("9999-12-15", 1)).toThrow(/range/);
  });

  it("rejects arithmetic that underflows before year 0001", () => {
    expect(() => addPeriod("0001-01-01", 1, "YEARS")).not.toThrow(); // 0002 is fine
    expect(() => addMonthsRule("0001-01-15", -12)).toThrow(/range/);
  });

  // A large day step can push the Date past its ±8.64e15 ms limit, at which point
  // every UTC getter returns NaN. Without an explicit NaN check, the year-range
  // comparison (every test against NaN is false) would let it through and emit
  // "0NaN-NaN-NaN"; it must hit the same range error the in-bounds checks raise.
  it("rejects a day step large enough to overflow the Date range", () => {
    expect(() => addDays("2025-01-01", 300_000_000)).toThrow(/range/);
    expect(() => addPeriod("2025-01-01", 300_000_000, "DAYS")).toThrow(/range/);
    expect(() => addDays("2025-01-01", Number.MAX_SAFE_INTEGER)).toThrow(
      /range/,
    );
  });

  it("never returns a malformed NaN-laden date string", () => {
    expect(() => addDays("2025-01-01", 1e17)).toThrow(/range/);
    // The classic symptom of the overflow was a "0NaN-NaN-NaN" result; the
    // clean range error must never carry "NaN" through to the caller.
    try {
      addDays("2025-01-01", 300_000_000);
    } catch (e) {
      expect((e as Error).message).not.toMatch(/NaN/);
    }
  });
});

describe("comparisons on ISO dates", () => {
  it("lt / gt / eq", () => {
    expect(lt("2024-01-01", "2024-01-02")).toBe(true);
    expect(gt("2024-01-02", "2024-01-01")).toBe(true);
    expect(eq("2024-01-02", "2024-01-02")).toBe(true);
    expect(lt("2024-01-02", "2024-01-01")).toBe(false);
  });
});

describe("laterOf — the symmetric calendar max", () => {
  it("returns the later date regardless of argument order", () => {
    expect(laterOf("2024-01-01", "2024-06-30")).toBe("2024-06-30");
    expect(laterOf("2024-06-30", "2024-01-01")).toBe("2024-06-30");
  });
  it("returns the shared date when the two are equal", () => {
    expect(laterOf("2024-03-15", "2024-03-15")).toBe("2024-03-15");
  });
});

// The per-policy cases above mostly step into February, where VESTING_START_DAY
// (from a 31st origin) and LAST_DAY_OF_MONTH collapse onto the same month-end.
// Stepping into a longer month from a mid-month start pulls the three computable
// policies apart — each resolves to a distinct day.
describe("addMonthsRule — the computable policies are distinct in a long month", () => {
  // Mar 15 + 1mo → April (30 days).
  it("VESTING_START_DAY keeps the origin's day (15)", () => {
    expect(addMonthsRule("2024-03-15", 1, "VESTING_START_DAY")).toBe(
      "2024-04-15",
    );
  });

  it("FIRST_DAY_OF_MONTH ignores the origin and picks the 1st", () => {
    expect(addMonthsRule("2024-03-15", 1, "FIRST_DAY_OF_MONTH")).toBe(
      "2024-04-01",
    );
  });

  it("LAST_DAY_OF_MONTH ignores the origin and picks the 30th", () => {
    expect(addMonthsRule("2024-03-15", 1, "LAST_DAY_OF_MONTH")).toBe(
      "2024-04-30",
    );
  });
});

// A segment of several multi-month periods is one step of their combined length.
describe("addPeriod — a segment of several multi-month periods", () => {
  it("4 occurrences × 3-month period steps a full 12 months", () => {
    expect(addPeriod("2024-01-15", 4 * 3, "MONTHS")).toBe("2025-01-15");
  });
});

// The rejection side of the 0001–9999 range (year 0000 / past 9999) is covered
// in the "year range" block above; these pin the acceptance side — a date sitting
// exactly on each endpoint round-trips instead of being rejected. 9999-12-31 is
// also the contingent-start sentinel, so it must stay representable.
describe("year range — the 0001 and 9999 endpoints are representable", () => {
  it("accepts a date in year 0001 (range floor)", () => {
    expect(addDays("0001-01-01", 5)).toBe("0001-01-06");
  });

  it("accepts 9999-12-31 (range ceiling, the contingent-start sentinel date)", () => {
    expect(addDays("9999-12-30", 1)).toBe("9999-12-31");
  });

  it("cannot step the sentinel date forward — it overflows the range", () => {
    // Load-bearing for contingent-start storage: the sentinel (9999-12-31, defined
    // in @vestlang/core) must be real but unsteppable, so a real run off it fails
    // visibly rather than silently producing dates.
    expect(() => addDays("9999-12-31", 1)).toThrow(/representable range/);
    expect(() => addPeriod("9999-12-31", 1, "MONTHS")).toThrow(
      /representable range/,
    );
  });
});
