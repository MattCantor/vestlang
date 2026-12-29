import { describe, it, expect } from "vitest";
import type {
  Amount,
  Finding,
  Program,
  ResolutionContextInput,
  VestingPeriod,
} from "@vestlang/types";
import { templateAllocation, type TemplateAllocation } from "@vestlang/core";
import { findingsFromTemplateAllocation } from "../src/index";
import { resolveToCore } from "../src/resolve/index";
import { makeSingletonSchedule, makeVestingBaseDate } from "./helpers";
import { makeSingletonNode } from "./helpers";

const yearly: VestingPeriod = { type: "MONTHS", length: 12, occurrences: 1 };

const portion = (numerator: number, denominator: number): Amount => ({
  type: "PORTION",
  numerator,
  denominator,
});

const stmt = (amount: Amount, periodicity: VestingPeriod) => ({
  type: "STATEMENT" as const,
  amount,
  expr: makeSingletonSchedule(
    makeSingletonNode(makeVestingBaseDate("2025-01-01")),
    periodicity,
  ),
});

const over: Finding = {
  kind: "over-allocation",
  severity: "error",
  sum: { numerator: 3, denominator: 2 },
  path: ["Program"],
};

const under: Finding = {
  kind: "under-allocation",
  severity: "warning",
  sum: { numerator: 1, denominator: 2 },
  path: ["Program"],
};

describe("findingsFromTemplateAllocation", () => {
  const threeHalves: TemplateAllocation = { total: "1.5", status: "over" };
  const half: TemplateAllocation = { total: "0.5", status: "under" };

  it("reports an over-allocation as an error, whatever the grant size", () => {
    expect(findingsFromTemplateAllocation(threeHalves, 1000)).toEqual([over]);
    expect(findingsFromTemplateAllocation(threeHalves, 0)).toEqual([over]);
  });

  it("warns on an under-allocation, but not for a zero-share grant", () => {
    expect(findingsFromTemplateAllocation(half, 1000)).toEqual([under]);
    expect(findingsFromTemplateAllocation(half, 0)).toEqual([]);
  });

  it("raises nothing for an exact fit", () => {
    const exact: TemplateAllocation = { total: "1", status: "exact" };
    expect(findingsFromTemplateAllocation(exact, 1000)).toEqual([]);
  });

  it("throws on a total too large to hold as a fraction", () => {
    const huge: TemplateAllocation = {
      total: "18014398509481981",
      status: "over",
    };
    expect(() => findingsFromTemplateAllocation(huge, 1000)).toThrow(
      /Number\.MAX_SAFE_INTEGER/,
    );
  });
});

// The drift guard: a program resolved live and its resolved template re-checked
// the way a stored one is must agree, and @vestlang/core's own status must agree
// with both. The shares are exact in ten decimal places, so storing them doesn't
// move the sum. (Core's tests cover the sum itself.)
describe("live and stored-template allocation findings agree", () => {
  const ctxInput = (grantQuantity: number): ResolutionContextInput => ({
    grantDate: "2025-01-01",
    events: {},
    grantQuantity,
  });

  const bothPaths = (amount: Amount, grantQuantity: number) => {
    const program: Program = [stmt(amount, yearly)];
    const resolved = resolveToCore(program, ctxInput(grantQuantity));
    if (resolved.kind !== "template") {
      throw new Error(`expected a template, got ${resolved.kind}`);
    }
    const allocation = templateAllocation(resolved.template);
    return {
      status: allocation.status,
      live: resolved.findings.filter(
        (f) => f.kind === "over-allocation" || f.kind === "under-allocation",
      ),
      stored: findingsFromTemplateAllocation(allocation, grantQuantity),
    };
  };

  it("an over-allocating program is the same error on both paths", () => {
    expect(bothPaths(portion(3, 2), 1000)).toEqual({
      status: "over",
      live: [over],
      stored: [over],
    });
  });

  it("an under-allocating program is the same warning on both paths", () => {
    expect(bothPaths(portion(1, 2), 1000)).toEqual({
      status: "under",
      live: [under],
      stored: [under],
    });
  });

  it("a zero-share grant still gets the over-allocation error on both paths", () => {
    expect(bothPaths(portion(3, 2), 0)).toEqual({
      status: "over",
      live: [over],
      stored: [over],
    });
  });

  it("a zero-share grant gets no under-allocation warning on either path", () => {
    expect(bothPaths(portion(1, 2), 0)).toEqual({
      status: "under",
      live: [],
      stored: [],
    });
  });
});
