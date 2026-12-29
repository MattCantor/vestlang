import { describe, it, expect } from "vitest";
import {
  apportionStored,
  fractionToNumeric,
  isNumeric,
  parseDecimal,
  validateNumeric,
  renderFixed,
} from "../src/numeric";
import type { Fraction, OCFNumeric } from "@vestlang/types";
import { analyzePrecision } from "../src/precision";

// The OCF Numeric boundary: split a decimal into its exact parts on the way in,
// render an exact rational onto the ten-place storage grid on the way out.

describe("parseDecimal — split a Numeric into its exact parts", () => {
  it("reads the digits as one integer over ten to the number of places", () => {
    expect(parseDecimal("3")).toEqual({
      places: 0,
      scaledValue: 3n,
      scale: 1n,
    });
    expect(parseDecimal("0.3333")).toEqual({
      places: 4,
      scaledValue: 3333n,
      scale: 10000n,
    });
    expect(parseDecimal("0.321")).toEqual({
      places: 3,
      scaledValue: 321n,
      scale: 1000n,
    });
    // The places are the ones written, so trailing zeros count.
    expect(parseDecimal("1.00")).toEqual({
      places: 2,
      scaledValue: 100n,
      scale: 100n,
    });
    expect(parseDecimal("-0.5")).toEqual({
      places: 1,
      scaledValue: -5n,
      scale: 10n,
    });
  });

  it("reads the grammar's permissive forms canonically rather than rejecting them", () => {
    // The OCF pattern admits a leading +, leading zeros, and a signed zero.
    expect(parseDecimal("+3").scaledValue).toBe(3n);
    expect(parseDecimal("01").scaledValue).toBe(1n);
    expect(parseDecimal("-0").scaledValue).toBe(0n);
  });

  it("stays exact past Number.MAX_SAFE_INTEGER", () => {
    expect(parseDecimal("99999999999999999999").scaledValue).toBe(
      99999999999999999999n,
    );
  });

  it.each([
    ["1e-05"], // scientific notation
    [".5"], // leading dot
    ["0.12345678901"], // >10 dp
  ])("rejects %j, which is outside the OCF grammar", (value) => {
    expect(() => parseDecimal(value)).toThrow(
      new Error(`expected an OCF Numeric string (got "${value}")`),
    );
  });
});

describe("fractionToNumeric — render an exact rational to a Numeric", () => {
  it("writes a fraction that lands on the ten-place grid exactly, in minimal form", () => {
    expect(fractionToNumeric({ numerator: 1, denominator: 2 })).toBe("0.5");
    expect(fractionToNumeric({ numerator: 1, denominator: 4 })).toBe("0.25");
    expect(fractionToNumeric({ numerator: 3, denominator: 8 })).toBe("0.375");
    expect(fractionToNumeric({ numerator: 1, denominator: 1 })).toBe("1");
  });

  it("rounds a repeating or over-long fraction UP to the next grid value", () => {
    // Up, so the share math's floor lands on the intended count instead of a
    // share short of it.
    expect(fractionToNumeric({ numerator: 1, denominator: 3 })).toBe(
      "0.3333333334",
    );
    expect(fractionToNumeric({ numerator: 2, denominator: 3 })).toBe(
      "0.6666666667",
    );
    // 1/2048 = 0.00048828125 terminates but needs 11 places, so it rounds too.
    expect(fractionToNumeric({ numerator: 1, denominator: 2048 })).toBe(
      "0.0004882813",
    );
  });

  it("carries the round-up out of the tenth place instead of growing an eleventh", () => {
    // 1 − 10^-11 rounds to a whole 1. Bumping the last of ten accumulated digits
    // would carry into an eleven-place string the grammar rejects.
    const justUnderOne = { numerator: 99999999999, denominator: 100000000000 };
    const rendered = fractionToNumeric(justUnderOne);
    expect(rendered).toBe("1");
    expect(isNumeric(rendered)).toBe(true);
  });

  it("trims the zeros the round-up itself produces", () => {
    // 0.12345678995 rounds to 0.1234567900 — the trailing zeros have to go after
    // the rounding, not before it.
    const rendered = fractionToNumeric({
      numerator: 12345678995,
      denominator: 100000000000,
    });
    expect(rendered).toBe("0.12345679");
    expect(isNumeric(rendered)).toBe(true);
  });

  it("throws on a negative input (the producers never pass one)", () => {
    expect(() =>
      fractionToNumeric({ numerator: -1, denominator: 2 }),
    ).toThrow();
  });

  it("round-trips a fraction that fits the grid exactly", () => {
    for (const f of [
      { numerator: 1, denominator: 2 },
      { numerator: 3, denominator: 4 },
      { numerator: 3, denominator: 8 },
      { numerator: 7, denominator: 20 },
    ]) {
      const { scaledValue, scale } = parseDecimal(fractionToNumeric(f));
      // Equal as values: a/b = c/d exactly when a·d = c·b.
      expect(scaledValue * BigInt(f.denominator)).toBe(
        BigInt(f.numerator) * scale,
      );
    }
  });
});

describe("isNumeric / validateNumeric — the boundary guard", () => {
  it("accepts well-formed Numeric strings and rejects everything else", () => {
    expect(isNumeric("0.25")).toBe(true);
    expect(isNumeric("1")).toBe(true);
    expect(isNumeric("1e-5")).toBe(false);
    expect(isNumeric(".5")).toBe(false);
    expect(isNumeric("0.12345678901")).toBe(false);
    expect(isNumeric({ numerator: 1, denominator: 4 })).toBe(false);
    expect(isNumeric(0.25)).toBe(false);
  });

  it("validateNumeric returns the string when valid, throws when not", () => {
    expect(validateNumeric("0.5")).toBe("0.5");
    expect(() => validateNumeric("1e-5")).toThrow();
  });
});

describe("fractionToNumeric — domain guards", () => {
  it('writes a zero numerator as "0" (zero is in domain, not rejected)', () => {
    expect(fractionToNumeric({ numerator: 0, denominator: 1 })).toBe("0");
  });

  it("throws on a non-positive denominator", () => {
    expect(() =>
      fractionToNumeric({ numerator: 1, denominator: -2 }),
    ).toThrow();
  });
});

describe("renderFixed", () => {
  it("renders an integer numerator over 10^places, padding sub-1 values", () => {
    expect(renderFixed(5n, 0)).toBe("5"); // no point at zero places
    expect(renderFixed(125n, 3)).toBe("0.125");
    expect(renderFixed(25n, 2)).toBe("0.25");
  });
});

describe("apportionStored — schedule-whole share lowering", () => {
  const f = (numerator: number, denominator: number): Fraction => ({
    numerator,
    denominator,
  });

  // How many 10^-10 units make a whole grant.
  const WHOLE = 10n ** 10n;

  // The total parsed back from the stored set, in those units.
  const sumStored = (stored: OCFNumeric[]): bigint =>
    stored.reduce((sum, n) => {
      const { scaledValue, scale } = parseDecimal(n);
      return sum + scaledValue * (WHOLE / scale);
    }, 0n);

  it("three exact thirds store a set that sums to exactly 1", () => {
    const stored = apportionStored([f(1, 3), f(1, 3), f(1, 3)]);
    // Only the running totals are rounded up, so the first boundary carries the
    // extra ulp and the individual shares behind it read a hair low.
    expect(stored).toEqual(["0.3333333334", "0.3333333333", "0.3333333333"]);
    expect(sumStored(stored)).toBe(WHOLE); // exactly 1
  });

  it("rounds each running boundary up, so a partial schedule still gains the ulp", () => {
    // A lone third is under 100%, which is legal — and it must still store the
    // rounded-up value, or every under-allocating schedule keeps losing its share.
    expect(apportionStored([f(1, 3)])).toEqual(["0.3333333334"]);
    expect(apportionStored([f(1, 3), f(1, 3)])).toEqual([
      "0.3333333334",
      "0.3333333333",
    ]);
  });

  it("terminating shares are unchanged — no spurious bump", () => {
    expect(apportionStored([f(1, 2), f(1, 2)])).toEqual(["0.5", "0.5"]);
    expect(apportionStored([f(1, 4), f(3, 4)])).toEqual(["0.25", "0.75"]);
  });

  it("a lone 100% statement stores as the exact 1", () => {
    expect(apportionStored([f(1, 1)])).toEqual(["1"]);
  });

  it("an empty set apportions to nothing", () => {
    expect(apportionStored([])).toEqual([]);
  });

  it("sevenths keep the whole grant too", () => {
    const stored = apportionStored([f(1, 7), f(2, 7), f(4, 7)]);
    expect(sumStored(stored)).toBe(WHOLE); // sums to exactly 1
  });

  it("under-summing literal decimals are stored faithfully — nothing invented", () => {
    // Three hand-typed 0.3333333333 already sit on the grid, so every boundary is
    // exact and nothing is rounded; the under-allocation gate speaks downstream.
    const typed = f(3333333333, 10000000000);
    const stored = apportionStored([typed, typed, typed]);
    expect(stored).toEqual(["0.3333333333", "0.3333333333", "0.3333333333"]);
  });

  it("never rounds a sub-100% schedule up to a full grant", () => {
    // 0.99999999995 + 0.00000000001 = 0.99999999996, a shade under the whole
    // grant. Rounding the running total up would reach exactly 100% and vest a
    // share nobody scheduled, so every boundary is held one ulp below.
    const stored = apportionStored([
      f(99999999995, 100000000000),
      f(1, 100000000000),
    ]);
    expect(stored).toEqual(["0.9999999999", "0"]);
    // The cap applies to every boundary, not just the last: capping only the last
    // would leave the second statement holding a negative share.
    for (const s of stored)
      expect(parseDecimal(s).scaledValue).toBeGreaterThanOrEqual(0n);
  });

  it("over-summing shares are stored as-is (the persist gate refuses, not this helper)", () => {
    // 0.6 + 0.6 over-allocates; apportionStored must not throw — it stores
    // faithfully, and the no-cap rule keeps it honest rather than reshaping it to
    // 100%.
    expect(apportionStored([f(3, 5), f(3, 5)])).toEqual(["0.6", "0.6"]);
  });

  it("keeps the boundaries non-decreasing, so no statement stores a negative share", () => {
    const sets: Fraction[][] = [
      [f(1, 3), f(1, 3), f(1, 3)],
      [f(19, 48), f(29, 48)],
      [f(1, 7), f(2, 7), f(4, 7)],
      [f(99999999995, 100000000000), f(1, 100000000000)],
      [f(1, 3), f(1, 4)],
      [f(3, 5), f(3, 5)],
    ];
    for (const set of sets) {
      for (const s of apportionStored(set)) {
        expect(parseDecimal(s).scaledValue).toBeGreaterThanOrEqual(0n);
      }
    }
  });
});

describe("analyzePrecision — the boundary's own guard", () => {
  it("stays silent for a rounded-up third that lands the intended count", () => {
    const verdict = analyzePrecision(
      "0.3333333334",
      { numerator: 1, denominator: 3 },
      36000,
    );
    expect(verdict.kind).toBe("precise-enough");
  });

  it("raises no concern for a percentage that writes its fraction exactly", () => {
    expect(
      analyzePrecision("0.25", { numerator: 1, denominator: 4 }, 36000).kind,
    ).toBe("terminating");
  });
});
