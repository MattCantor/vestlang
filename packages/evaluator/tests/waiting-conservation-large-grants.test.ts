// A template stores each statement's percentage to ten decimal places, so on a
// large grant a stored third is worth visibly more shares than an exact third.
// These tests hold the waiting installments to the same stored percentages the
// dated ones are paid from: together they total what the grant delivers, neither
// more nor less.

import { describe, it, expect } from "vitest";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import {
  evaluateProgram,
  evaluateProgramWithContributions,
} from "../src/evaluate";
import { evaluateProgramAsOf } from "../src/asof";

const TRILLION = 1_000_000_000_000;
const FIRED = { ipo: "2025-02-01" };

const program = (dsl: string) => normalizeProgram(parse(dsl));

const context = (
  grantQuantity: number,
  events: Record<string, string> = {},
) => ({
  grantDate: "2025-01-01",
  events,
  grantQuantity,
});

const sum = (rows: readonly { amount: number }[]): bigint =>
  rows.reduce((total, row) => total + BigInt(row.amount), 0n);

// The headline installments, split into dated and waiting share totals. Every
// program here reduces to one template, so that is checked on the way through.
const totals = (
  dsl: string,
  grantQuantity: number,
  events?: Record<string, string>,
) => {
  const { resolvesTo } = evaluateProgram(
    program(dsl),
    context(grantQuantity, events),
  );
  expect(resolvesTo.status).toBe("template");
  const dated = sum(
    resolvesTo.installments.filter((i) => i.state === "RESOLVED"),
  );
  const waiting = sum(
    resolvesTo.installments.filter((i) => i.state === "UNRESOLVED"),
  );
  return { dated, waiting, total: dated + waiting };
};

const perStatement = (
  dsl: string,
  grantQuantity: number,
  events?: Record<string, string>,
) =>
  evaluateProgramWithContributions(
    program(dsl),
    context(grantQuantity, events),
  ).contributions.map((c) => sum(c.installments));

const datedThenHeld = (first: string, rest: string) =>
  `${first} VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month ` +
  `THEN ${rest} VEST OVER 2 months EVERY 1 month CLIFF EVENT ipo`;

describe("a dated statement followed by one held on an event", () => {
  // Each grant is the smallest at which sizing the held statement from its exact
  // fraction, rather than its stored percentage, would list one share too many.
  it.each([
    ["1/3", "2/3", 5_000_000_000],
    ["19/48", "29/48", 312_500_021],
    ["1/48", "47/48", 312_500_015],
    ["1/365", "364/365", 37_735_889],
  ])("%s then %s totals the grant at and just below %i", (first, rest, n) => {
    const dsl = datedThenHeld(first, rest);
    expect(totals(dsl, n - 1).total).toBe(BigInt(n - 1));
    expect(totals(dsl, n).total).toBe(BigInt(n));
  });

  it.each([TRILLION, 9_000_000_000_000_000])(
    "a third then two thirds totals the grant at %i",
    (n) => {
      expect(totals(datedThenHeld("1/3", "2/3"), n).total).toBe(BigInt(n));
    },
  );

  it("the as-of summary accounts for the whole grant and no more", () => {
    const result = evaluateProgramAsOf(program(datedThenHeld("1/3", "2/3")), {
      ...context(TRILLION),
      asOf: "2025-02-15",
    });
    expect(result.impossible).toEqual([]);
    expect(
      sum(result.vested) + sum(result.unvested) + BigInt(result.unresolved),
    ).toBe(BigInt(TRILLION));
  });

  it("a program that allocates two thirds lists what firing delivers", () => {
    const dsl = datedThenHeld("1/3", "1/3");
    const unfired = totals(dsl, TRILLION);
    const fired = totals(dsl, TRILLION, FIRED);
    expect(unfired.waiting).toBeGreaterThan(0n);
    expect(fired.waiting).toBe(0n);
    expect(unfired.total).toBe(fired.dated);
    expect(unfired.total).toBeLessThan(BigInt(TRILLION));
  });
});

describe("other arrangements of dated and waiting statements", () => {
  it("a chain of thirds with only the last held totals the grant", () => {
    const { waiting, total } = totals(
      "1/3 VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month " +
        "THEN 1/3 VEST OVER 2 months EVERY 1 month " +
        "THEN 1/3 VEST OVER 2 months EVERY 1 month CLIFF EVENT ipo",
      TRILLION,
    );
    expect(waiting).toBeGreaterThan(0n);
    expect(total).toBe(BigInt(TRILLION));
  });

  it("a held statement written ahead of the dated one totals the grant", () => {
    expect(
      totals(
        "1/3 VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month CLIFF EVENT ipo " +
          "PLUS 2/3 VEST FROM DATE 2025-03-01 OVER 2 months EVERY 1 month",
        TRILLION,
      ),
    ).toEqual({
      dated: 666_666_666_600n,
      waiting: 333_333_333_400n,
      total: BigInt(TRILLION),
    });
  });
});

describe("programs with nothing dated yet", () => {
  it("each statement of a waiting chain claims what it is later paid", () => {
    const dsl =
      "1/3 VEST FROM EVENT ipo OVER 2 months EVERY 1 month " +
      "THEN 1/3 VEST OVER 2 months EVERY 1 month " +
      "THEN 1/3 VEST OVER 2 months EVERY 1 month";
    const expected = [333_333_333_400n, 333_333_333_300n, 333_333_333_300n];

    expect(perStatement(dsl, TRILLION)).toEqual(expected);
    expect(perStatement(dsl, TRILLION, FIRED)).toEqual(expected);
    expect(totals(dsl, TRILLION)).toMatchObject({
      dated: 0n,
      total: BigInt(TRILLION),
    });
    expect(totals(dsl, TRILLION, FIRED)).toMatchObject({
      waiting: 0n,
      total: BigInt(TRILLION),
    });
  });

  it("a lone third claims what it is later paid", () => {
    const dsl = "1/3 VEST FROM EVENT ipo OVER 2 months EVERY 1 month";
    expect(totals(dsl, TRILLION)).toMatchObject({
      dated: 0n,
      waiting: 333_333_333_400n,
    });
    expect(totals(dsl, TRILLION, FIRED)).toMatchObject({
      dated: 333_333_333_400n,
      waiting: 0n,
    });
  });
});
