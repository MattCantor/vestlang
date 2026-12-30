import { describe, it, expect } from "vitest";
import { statementAnchors } from "../src/anchors";
import type { OCFVestingStatement } from "../src/types";

const monthly = (
  order: number,
  occurrences: number,
  extra: { vesting_day_of_month?: "LAST_DAY_OF_MONTH" } = {},
): OCFVestingStatement => ({
  order,
  percentage: "0.5",
  schedule: { occurrences, period: 1, period_type: "MONTHS", ...extra },
});

const anchorsOf = (
  statements: OCFVestingStatement[],
  start: string,
  dom?: "LAST_DAY_OF_MONTH",
) =>
  statementAnchors(statements, start, dom).map((a) => ({
    order: a.statement.order,
    anchor: a.anchor,
    dom: a.dom,
  }));

describe("statementAnchors", () => {
  it("chains each statement off where the previous grid ended, in order", () => {
    // Given out of order on purpose: the walk follows `order`.
    expect(anchorsOf([monthly(2, 3), monthly(1, 4)], "2025-01-15")).toEqual([
      { order: 1, anchor: "2025-01-15", dom: undefined },
      { order: 2, anchor: "2025-05-15", dom: undefined },
    ]);
  });

  it("steps past a pure milestone by zero", () => {
    const milestone: OCFVestingStatement = {
      order: 1,
      percentage: "0.5",
      event_condition: { event_id: "ipo" },
    };
    expect(
      anchorsOf([milestone, monthly(2, 4)], "2025-01-15").map((a) => a.anchor),
    ).toEqual(["2025-01-15", "2025-01-15"]);
  });

  it("returns to the start date's day after a short month", () => {
    // February clamps the first handoff to the 28th. The next step aims for the
    // 31st again, because the grant's vesting day is the start date's day.
    const tenDays: OCFVestingStatement = {
      order: 3,
      percentage: "0.5",
      schedule: { occurrences: 1, period: 10, period_type: "DAYS" },
    };
    expect(
      anchorsOf([monthly(1, 1), monthly(2, 1), tenDays], "2025-01-31").map(
        (a) => a.anchor,
      ),
    ).toEqual(["2025-01-31", "2025-02-28", "2025-03-31"]);
  });

  it("prefers the segment's day-of-month over the runtime's", () => {
    const [head, tail] = anchorsOf(
      [
        monthly(1, 1, { vesting_day_of_month: "LAST_DAY_OF_MONTH" }),
        monthly(2, 1),
      ],
      "2025-01-31",
    );
    expect(head.dom).toBe("LAST_DAY_OF_MONTH");
    expect(tail.dom).toBeUndefined();
    expect(tail.anchor).toBe("2025-02-28");
  });

  it("falls back to the runtime's day-of-month", () => {
    const [, tail] = anchorsOf(
      [monthly(1, 1), monthly(2, 1)],
      "2025-01-31",
      "LAST_DAY_OF_MONTH",
    );
    expect(tail.dom).toBe("LAST_DAY_OF_MONTH");
  });
});
