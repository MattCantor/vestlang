// Which statements the day-of-month policy reaches. It picks the day a schedule
// lands on when that schedule steps in months or years, and the statement's cliff
// follows. A statement that steps in days, or that has no OVER/EVERY at all, isn't
// touched by it, and neither is its cliff, even one counted in months.

import { readFileSync } from "node:fs";
import { describe, it, expect } from "vitest";
import type {
  Installment,
  ResolutionContextInput,
  ResolvedInstallment,
  VestingDayOfMonth,
} from "@vestlang/types";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import { evaluateProgram } from "../src/evaluate";

const evaluate = (
  dsl: string,
  vesting_day_of_month: VestingDayOfMonth,
  events: ResolutionContextInput["events"] = {},
) =>
  evaluateProgram(normalizeProgram(parse(dsl)), {
    grantDate: "2025-01-15",
    events,
    grantQuantity: 400,
    vesting_day_of_month,
  });

const dated = (installments: readonly Installment[]) =>
  installments
    .filter((i): i is ResolvedInstallment => i.state === "RESOLVED")
    .map((i) => ({ date: i.date, amount: i.amount }));

const POLICIES: VestingDayOfMonth[] = [
  "VESTING_START_DAY",
  "VESTING_START_DAY_MINUS_ONE",
  "FIRST_DAY_OF_MONTH",
  "LAST_DAY_OF_MONTH",
];

const DAY_GRID = "VEST FROM DATE 2025-01-15 OVER 120 days EVERY 30 days";
const HELD_CLIFF = "CLIFF vestingStart + 2 months AFTER EVENT ipo";

describe.each(POLICIES)(
  "a month-counted cliff off a monthly grid, %s",
  (dom) => {
    // The 30-day grid reaches 02-14 before the cliff, so the lump is one installment.
    const DAY_GRID_ROWS = [
      { date: "2025-03-15", amount: 100 },
      { date: "2025-03-16", amount: 100 },
      { date: "2025-04-15", amount: 100 },
      { date: "2025-05-15", amount: 100 },
    ];

    it("keeps the start's day on a schedule that steps in days", () => {
      const { resolvesTo } = evaluate(`${DAY_GRID} CLIFF 2 months`, dom);
      expect(dated(resolvesTo.installments)).toEqual(DAY_GRID_ROWS);
    });

    it("keeps the start's day when the cliff is held for an event", () => {
      const { resolvesTo } = evaluate(`${DAY_GRID} ${HELD_CLIFF}`, dom, {
        ipo: "2025-02-01",
      });
      expect(dated(resolvesTo.installments)).toEqual(DAY_GRID_ROWS);
    });

    it("keeps the start's day on a single lump", () => {
      const { resolvesTo } = evaluate(
        "VEST FROM DATE 2025-01-15 CLIFF 2 months",
        dom,
      );
      expect(dated(resolvesTo.installments)).toEqual([
        { date: "2025-03-15", amount: 400 },
      ]);
    });

    it("keeps the start's day on a single lump held for an event", () => {
      const { resolvesTo } = evaluate(
        `VEST FROM DATE 2025-01-15 ${HELD_CLIFF}`,
        dom,
        { ipo: "2025-02-01" },
      );
      expect(dated(resolvesTo.installments)).toEqual([
        { date: "2025-03-15", amount: 400 },
      ]);
    });
  },
);

describe("LAST_DAY_OF_MONTH beside a schedule that steps in days", () => {
  it("judges each statement of a chain by its own schedule", () => {
    const { resolvesTo } = evaluate(
      `0.5 ${DAY_GRID} CLIFF 2 months THEN 0.5 VEST OVER 4 months EVERY 1 month CLIFF 2 months`,
      "LAST_DAY_OF_MONTH",
    );
    expect(dated(resolvesTo.installments)).toEqual([
      { date: "2025-03-15", amount: 50 },
      { date: "2025-03-16", amount: 50 },
      { date: "2025-04-15", amount: 50 },
      { date: "2025-05-15", amount: 50 },
      { date: "2025-07-31", amount: 100 },
      { date: "2025-08-31", amount: 50 },
      { date: "2025-09-30", amount: 50 },
    ]);
  });

  it("judges a gate on the cliff against the date the cliff lands on", () => {
    // The cliff is 2025-03-15, so an ipo on the 20th is too late for it to come after.
    const { resolvesTo } = evaluate(
      `${DAY_GRID} ${HELD_CLIFF}`,
      "LAST_DAY_OF_MONTH",
      { ipo: "2025-03-20" },
    );
    expect(resolvesTo.status).toBe("impossible");
    expect(dated(resolvesTo.installments)).toEqual([]);
  });

  it("discloses that same date while the event is still pending", () => {
    const { absenceAssumptions } = evaluate(
      `${DAY_GRID} CLIFF vestingStart + 2 months BEFORE EVENT ipo`,
      "LAST_DAY_OF_MONTH",
    );
    expect(
      absenceAssumptions.map(({ eventId, through }) => ({ eventId, through })),
    ).toEqual([{ eventId: "ipo", through: "2025-03-15" }]);
  });
});

// The table under "What the day-of-month policy applies to" in the evaluation page.
// Each date is where the program's first shares vest.
describe("the day-of-month table in the docs", () => {
  const page = readFileSync(
    new URL("../../../apps/docs/docs/evaluation.md", import.meta.url),
    "utf8",
  );

  it.each([
    {
      dsl: "VEST FROM DATE 2025-01-15 + 2 months",
      label: "",
      byDefault: "2025-03-15",
      lastDay: "2025-03-15",
    },
    {
      dsl: "VEST FROM DATE 2025-01-15 CLIFF 2 months",
      label: "",
      byDefault: "2025-03-15",
      lastDay: "2025-03-15",
    },
    {
      dsl: "VEST FROM DATE 2025-01-15 OVER 2 months EVERY 2 months",
      label: "",
      byDefault: "2025-03-15",
      lastDay: "2025-03-31",
    },
    {
      dsl: "VEST FROM DATE 2025-01-15 OVER 120 days EVERY 30 days CLIFF 2 months",
      label: "cliff ",
      byDefault: "2025-03-15",
      lastDay: "2025-03-15",
    },
    {
      dsl: "VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF 2 months",
      label: "cliff ",
      byDefault: "2025-03-15",
      lastDay: "2025-03-31",
    },
  ])("$dsl", ({ dsl, label, byDefault, lastDay }) => {
    const firstDate = (dom: VestingDayOfMonth) =>
      dated(evaluate(dsl, dom).resolvesTo.installments)[0].date;
    expect(firstDate("VESTING_START_DAY")).toBe(byDefault);
    expect(firstDate("LAST_DAY_OF_MONTH")).toBe(lastDay);
    expect(page).toContain(
      `| \`${dsl}\` | ${label}${byDefault} | ${label}${lastDay} |`,
    );
  });
});
