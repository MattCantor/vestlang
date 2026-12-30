import { describe, it, expect } from "vitest";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import type { Finding } from "@vestlang/types";
import { evaluateProgram } from "../src/index";

// A template stores each statement's percentage to ten decimal places, and on a very
// large grant that rounding is worth whole shares. These pin when the evaluator says
// so, and that both counts come from running totals over the whole program.

const TRILLION = 1_000_000_000_000;

const evaluate = (dsl: string, grantQuantity: number) =>
  evaluateProgram(normalizeProgram(parse(dsl)), {
    grantDate: "2025-01-01",
    events: {},
    grantQuantity,
  });

const ofKind = (findings: Finding[], kind: Finding["kind"]) =>
  findings.filter((f) => f.kind === kind);

const roundingFindings = (dsl: string, grantQuantity: number) =>
  ofKind(evaluate(dsl, grantQuantity).findings, "stored-percentage-rounding");

const warning = (
  statement: number,
  shares: number,
  exactShares: number,
): Finding => ({
  kind: "stored-percentage-rounding",
  severity: "warning",
  shares,
  exactShares,
  path: ["statements", statement],
});

const chain = (head: string, tail: string) =>
  `${head} VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month ` +
  `THEN ${tail} VEST OVER 2 months EVERY 1 month`;

describe("a statement whose stored percentage changes its share count", () => {
  it.each(["1/3", "333333333333"])("warns for a lone %s", (amount) => {
    expect(
      roundingFindings(
        `${amount} VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month`,
        TRILLION,
      ),
    ).toEqual([warning(0, 333_333_333_400, 333_333_333_333)]);
  });

  it("warns once per statement of a chain, in program order", () => {
    expect(roundingFindings(chain("1/3", "2/3"), TRILLION)).toEqual([
      warning(0, 333_333_333_400, 333_333_333_333),
      warning(1, 666_666_666_600, 666_666_666_667),
    ]);
  });

  it("warns for a statement still waiting on its event", () => {
    expect(
      roundingFindings(
        "1/3 VEST FROM EVENT ipo OVER 2 months EVERY 1 month",
        TRILLION,
      ),
    ).toEqual([warning(0, 333_333_333_400, 333_333_333_333)]);
  });

  it("warns alongside the cliff's own precision warning", () => {
    const { findings } = evaluate(
      "1/3 VEST FROM DATE 2025-01-01 OVER 3 years EVERY 1 year CLIFF 1 year",
      TRILLION,
    );
    expect(
      ofKind(findings, "precision-insufficient").map((f) => f.path),
    ).toEqual([["statements", 0, "cliff"]]);
    expect(ofKind(findings, "stored-percentage-rounding")).toEqual([
      warning(0, 333_333_333_400, 333_333_333_333),
    ]);
  });
});

describe("where the warning starts", () => {
  it("is silent one share below the size at which thirds first go wrong", () => {
    expect(roundingFindings(chain("1/3", "2/3"), 4_999_999_999)).toEqual([]);
  });

  it("warns at a difference of a single share", () => {
    expect(roundingFindings(chain("1/3", "2/3"), 5_000_000_000)).toEqual([
      warning(0, 1_666_666_667, 1_666_666_666),
      warning(1, 3_333_333_333, 3_333_333_334),
    ]);
  });
});

describe("schedules that get no warning", () => {
  it.each([
    chain("1/3", "2/3"),
    "10000 VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month",
  ])("an ordinary grant: %s", (dsl) => {
    const { findings } = evaluate(dsl, 30_000);
    expect(ofKind(findings, "stored-percentage-rounding")).toEqual([]);
    expect(ofKind(findings, "over-allocation")).toEqual([]);
  });

  it.each([TRILLION, 9_000_000_000_000_000])(
    "fractions with an exact ten-place decimal, at %d shares",
    (grantQuantity) => {
      expect(roundingFindings(chain("1/4", "3/4"), grantQuantity)).toEqual([]);
    },
  );

  it("a program that doesn't reduce to a template, which uses the exact fractions", () => {
    const schedule = evaluate(
      "1/3 VEST FROM DATE 2025-01-01 OVER 2 months EVERY 1 month " +
        "PLUS 2/3 VEST FROM EVENT a OVER 2 months EVERY 1 month",
      TRILLION,
    );
    expect(schedule.resolvesTo.status).toBe("events-only");
    expect(ofKind(schedule.findings, "stored-percentage-rounding")).toEqual([]);
  });

  it("an over-allocating program, which gets the error instead", () => {
    const schedule = evaluate(chain("2/3", "2/3"), TRILLION);
    expect(schedule.resolvesTo.status).toBe("template");
    expect(ofKind(schedule.findings, "over-allocation")).toHaveLength(1);
    expect(ofKind(schedule.findings, "stored-percentage-rounding")).toEqual([]);
  });
});
