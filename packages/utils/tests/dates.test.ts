import { describe, it, expect, vi, afterEach } from "vitest";
import {
  CONTINGENT_START_SENTINEL,
  daysBetween,
  eq,
  gt,
  isContingentStartSentinel,
  isValidCalendarDate,
  laterOf,
  lt,
  todayISO,
} from "../src/dates";

describe("isValidCalendarDate", () => {
  it("accepts real dates, including the leap day", () => {
    for (const s of ["2025-01-31", "2024-02-29", "2025-12-31", "0001-01-01"]) {
      expect(isValidCalendarDate(s)).toBe(true);
    }
  });

  it("rejects impossible days", () => {
    expect(isValidCalendarDate("2025-02-31")).toBe(false);
    expect(isValidCalendarDate("2023-02-29")).toBe(false); // non-leap Feb 29
    expect(isValidCalendarDate("2025-04-31")).toBe(false); // April has 30
    expect(isValidCalendarDate("2025-01-00")).toBe(false);
  });

  it("rejects out-of-range months and years", () => {
    expect(isValidCalendarDate("2025-13-01")).toBe(false);
    expect(isValidCalendarDate("2025-00-15")).toBe(false);
    expect(isValidCalendarDate("0000-01-01")).toBe(false);
  });

  it("rejects anything that isn't strict YYYY-MM-DD", () => {
    for (const s of [
      "2025-1-1",
      "25-01-01",
      "2025/01/01",
      "2025-01-01T00:00:00Z",
      "",
      "garbage",
    ]) {
      expect(isValidCalendarDate(s)).toBe(false);
    }
  });

  it("rejects a valid date carrying leading junk (the match is anchored)", () => {
    // An un-anchored regex would find the date as a suffix and accept it.
    expect(isValidCalendarDate("x2025-01-01")).toBe(false);
  });

  it("applies the centennial leap rule", () => {
    expect(isValidCalendarDate("2000-02-29")).toBe(true); // div by 400
    expect(isValidCalendarDate("1900-02-29")).toBe(false); // div by 100, not 400
  });
});

describe("isContingentStartSentinel", () => {
  it("is true for the reserved sentinel value", () => {
    expect(isContingentStartSentinel(CONTINGENT_START_SENTINEL)).toBe(true);
    expect(isContingentStartSentinel("9999-12-31")).toBe(true);
  });

  it("is false for an ordinary date", () => {
    expect(isContingentStartSentinel("2025-01-01")).toBe(false);
    // A neighbouring real far-future date is not reserved.
    expect(isContingentStartSentinel("9999-12-30")).toBe(false);
  });
});

describe("todayISO", () => {
  afterEach(() => vi.useRealTimers());

  it("returns a strict YYYY-MM-DD string", () => {
    expect(todayISO()).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it("returns a real calendar date", () => {
    expect(isValidCalendarDate(todayISO())).toBe(true);
  });

  it("zero-pads a single-digit month and day against a frozen clock", () => {
    // 7 March 2025, constructed in local time so the read (also local) is
    // timezone-stable. Pins the +1 month shift and the two-place padding.
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2025, 2, 7));
    expect(todayISO()).toBe("2025-03-07");
  });
});

describe("comparisons", () => {
  const earlier = "2024-01-31";
  const base = "2024-02-01";
  const later = "2024-02-02";

  it("lt holds only for a strictly earlier date", () => {
    expect(lt(earlier, base)).toBe(true);
    expect(lt(base, base)).toBe(false);
    expect(lt(later, base)).toBe(false);
  });

  it("gt holds only for a strictly later date", () => {
    expect(gt(earlier, base)).toBe(false);
    expect(gt(base, base)).toBe(false);
    expect(gt(later, base)).toBe(true);
  });

  it("eq holds only for the same date", () => {
    expect(eq(earlier, base)).toBe(false);
    expect(eq(base, base)).toBe(true);
    expect(eq(later, base)).toBe(false);
  });
});

describe("laterOf", () => {
  it("returns the later date in either argument order", () => {
    expect(laterOf("2024-01-01", "2024-06-30")).toBe("2024-06-30");
    expect(laterOf("2024-06-30", "2024-01-01")).toBe("2024-06-30");
  });

  it("returns the shared date on a tie", () => {
    expect(laterOf("2024-03-15", "2024-03-15")).toBe("2024-03-15");
  });
});

describe("daysBetween", () => {
  it("counts whole calendar days, signed by direction", () => {
    expect(daysBetween("2024-01-01", "2024-01-15")).toBe(14);
    expect(daysBetween("2024-01-15", "2024-01-01")).toBe(-14);
    expect(daysBetween("2024-01-10", "2024-01-10")).toBe(0);
  });

  it("is exact across a DST boundary and a leap day", () => {
    expect(daysBetween("2024-02-26", "2024-03-11")).toBe(14); // spring-forward
    expect(daysBetween("2024-02-28", "2024-03-01")).toBe(2); // leap day between
    expect(daysBetween("2023-02-28", "2023-03-01")).toBe(1); // no leap day
  });

  it("does not shift years below 100 into the 1900s", () => {
    expect(daysBetween("0099-12-31", "0100-01-01")).toBe(1);
  });
});
