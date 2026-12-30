import { describe, it, expect } from "vitest";
import { isValidCalendarDate } from "../src/calendar";

describe("isValidCalendarDate", () => {
  it.each([
    "2025-01-31",
    "2025-06-15",
    "2025-12-31",
    "0001-01-01",
    "9999-12-31",
  ])("accepts %s", (s) => {
    expect(isValidCalendarDate(s)).toBe(true);
  });

  it.each(["2025-02-31", "2023-02-29", "2025-04-31", "2025-01-00"])(
    "rejects %s, a day its month doesn't have",
    (s) => {
      expect(isValidCalendarDate(s)).toBe(false);
    },
  );

  it.each(["2025-13-01", "2025-00-15", "0000-01-01"])(
    "rejects %s, a month or year out of range",
    (s) => {
      expect(isValidCalendarDate(s)).toBe(false);
    },
  );

  it.each([
    "",
    "garbage",
    "2025/01/01",
    "20250101",
    "2025-1-1",
    "2025-1-01",
    "2025-01-1",
    "25-01-01",
    "x2025-01-01",
    " 2025-01-01",
    "2025-01-01 ",
    "2025-01-01T00:00:00Z",
  ])("rejects %j, which isn't exactly YYYY-MM-DD", (s) => {
    expect(isValidCalendarDate(s)).toBe(false);
  });

  it("follows the Gregorian leap rule", () => {
    expect(isValidCalendarDate("2024-02-29")).toBe(true);
    expect(isValidCalendarDate("1900-02-29")).toBe(false); // a century
    expect(isValidCalendarDate("2000-02-29")).toBe(true); // but divisible by 400
  });

  it.each([
    ["01", 31],
    ["02", 28],
    ["03", 31],
    ["04", 30],
    ["05", 31],
    ["06", 30],
    ["07", 31],
    ["08", 31],
    ["09", 30],
    ["10", 31],
    ["11", 30],
    ["12", 31],
  ])("month %s of 2025 ends on day %i", (month, last) => {
    expect(isValidCalendarDate(`2025-${month}-${last}`)).toBe(true);
    expect(isValidCalendarDate(`2025-${month}-${last + 1}`)).toBe(false);
  });
});
