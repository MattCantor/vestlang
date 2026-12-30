// Vestlang checks the dates it is given with `@vestlang/utils`, and the compiler's
// validator checks the dates in a runtime with `@vestlang/vesting-math`. The two
// packages each have their own `isValidCalendarDate`, and a date one accepted and
// the other refused would get through one door and be turned away at the next, so
// they have to agree. Which answer is right is tested in each package.

import { describe, it, expect } from "vitest";
import { isValidCalendarDate as engineAccepts } from "@vestlang/vesting-math";
import { isValidCalendarDate as vestlangAccepts } from "@vestlang/utils";

describe("the two calendar-date checks agree", () => {
  it.each([
    ["ordinary dates", ["2025-01-01", "2025-06-15", "2024-11-09"]],
    [
      "month ends",
      [
        "2025-01-31",
        "2025-01-32",
        "2025-04-30",
        "2025-04-31",
        "2025-02-28",
        "2025-02-29",
      ],
    ],
    ["leap days", ["2024-02-29", "2000-02-29", "2023-02-29", "1900-02-29"]],
    ["the first and last years", ["0001-01-01", "9999-12-31", "0000-01-01"]],
    [
      "months and days out of range",
      ["2025-00-15", "2025-13-01", "2025-01-00"],
    ],
    [
      "malformed strings",
      [
        "",
        "2025-1-01",
        "2025/01/01",
        "20250101",
        "x2025-01-01",
        "2025-01-01T00:00:00Z",
        "2025-01-01 ",
      ],
    ],
  ])("%s", (_name, dates) => {
    for (const date of dates) {
      expect(engineAccepts(date), JSON.stringify(date)).toBe(
        vestlangAccepts(date),
      );
    }
  });
});
