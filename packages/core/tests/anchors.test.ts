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

const anchorsOf = (statements: OCFVestingStatement[], start: string) =>
  statementAnchors(statements, start).map((a) => ({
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

  it("gives each statement the policy on its own schedule", () => {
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

  it("gives no policy to a schedule in days, even one that carries the field", () => {
    const days: OCFVestingStatement = {
      order: 1,
      percentage: "1",
      schedule: {
        occurrences: 4,
        period: 30,
        period_type: "DAYS",
        vesting_day_of_month: "LAST_DAY_OF_MONTH",
      },
    };
    expect(anchorsOf([days], "2025-01-15")).toEqual([
      { order: 1, anchor: "2025-01-15", dom: undefined },
    ]);
  });

  it("gives no policy to a milestone", () => {
    const milestone: OCFVestingStatement = {
      order: 1,
      percentage: "1",
      event_condition: { event_id: "ipo" },
    };
    expect(anchorsOf([milestone], "2025-01-15")).toEqual([
      { order: 1, anchor: "2025-01-15", dom: undefined },
    ]);
  });

  it("follows the policy on a schedule in years", () => {
    const yearly: OCFVestingStatement = {
      order: 1,
      percentage: "0.5",
      schedule: {
        occurrences: 1,
        period: 1,
        period_type: "YEARS",
        vesting_day_of_month: "LAST_DAY_OF_MONTH",
      },
    };
    expect(anchorsOf([yearly, monthly(2, 1)], "2025-01-15")).toEqual([
      { order: 1, anchor: "2025-01-15", dom: "LAST_DAY_OF_MONTH" },
      { order: 2, anchor: "2026-01-31", dom: undefined },
    ]);
  });
});
