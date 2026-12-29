import { describe, it, expect } from "vitest";
import {
  numericToFraction,
  sumShares,
  tryNumericToFraction,
} from "../src/numeric";

describe("numericToFraction", () => {
  it("reads integers and decimals as their exact reduced fraction", () => {
    expect(numericToFraction("3")).toEqual({ numerator: 3, denominator: 1 });
    expect(numericToFraction("0.3333")).toEqual({
      numerator: 3333,
      denominator: 10000,
    });
    expect(numericToFraction("0.321")).toEqual({
      numerator: 321,
      denominator: 1000,
    });
    expect(numericToFraction("1.00")).toEqual({
      numerator: 1,
      denominator: 1,
    });
    expect(numericToFraction("-0.5")).toEqual({
      numerator: -1,
      denominator: 2,
    });
  });

  it("reads the looser forms the pattern allows as their value", () => {
    expect(numericToFraction("+3")).toEqual({ numerator: 3, denominator: 1 });
    expect(numericToFraction("01")).toEqual({ numerator: 1, denominator: 1 });
    expect(numericToFraction("-0")).toEqual({ numerator: 0, denominator: 1 });
  });

  it.each([
    ["1e-05"], // scientific notation
    [".5"], // no leading digit
    ["0.12345678901"], // eleven places
  ])("throws on %j, which is not a Numeric", (value) => {
    expect(() => numericToFraction(value)).toThrow(
      new Error(`expected an OCF Numeric string (got "${value}")`),
    );
  });

  it("throws on a number, even one that would print as a Numeric", () => {
    expect(() => numericToFraction(0.25 as unknown as string)).toThrow(
      new Error("expected an OCF Numeric string (got 0.25)"),
    );
  });
});

describe("tryNumericToFraction", () => {
  it("returns the exact fraction for a well-formed value", () => {
    expect(tryNumericToFraction("0.25")).toEqual({
      numerator: 1,
      denominator: 4,
    });
  });

  it("returns null for a string outside the pattern instead of throwing", () => {
    expect(tryNumericToFraction("1e-5")).toBeNull();
  });
});

describe("values too large for a Fraction", () => {
  // Both are valid Numerics; no plain number holds them exactly.
  it.each([["99999999999999999999"], ["-99999999999999999999"]])(
    "%s throws from numericToFraction and is null from tryNumericToFraction",
    (oversized) => {
      expect(() => numericToFraction(oversized)).toThrow(
        new Error(
          `Numeric "${oversized}" reduces to ${oversized}/1, which exceeds ` +
            "Number.MAX_SAFE_INTEGER and can't be held exactly as a Fraction",
        ),
      );
      expect(tryNumericToFraction(oversized)).toBeNull();
    },
  );

  it.each([[Number.MAX_SAFE_INTEGER], [-Number.MAX_SAFE_INTEGER]])(
    "%d is still accepted",
    (limit) => {
      const exact = { numerator: limit, denominator: 1 };
      expect(numericToFraction(String(limit))).toEqual(exact);
      expect(tryNumericToFraction(String(limit))).toEqual(exact);
    },
  );
});

describe("sumShares", () => {
  it.each([
    [["1"], "1", "exact"],
    [["0.3333333333", "0.3333333333", "0.3333333334"], "1", "exact"],
    [["0.5", "0.25"], "0.75", "under"],
    [["0.3333333333", "0.3333333333", "0.3333333333"], "0.9999999999", "under"],
    [["0.75", "0.75"], "1.5", "over"],
    [["1", "0.0000000001"], "1.0000000001", "over"],
    [[], "0", "under"],
  ])("sums %j to %s, %s", (shares, total, status) => {
    expect(sumShares(shares)).toEqual({ total, status });
  });

  it.each([
    [["1.0"], "1"],
    [["1.50"], "1.5"],
    // The zeros in "20" are part of the number, not padding.
    [["10", "10"], "20"],
    [["0.0000000001"], "0.0000000001"],
  ])("writes the total of %j in minimal form, as %s", (shares, total) => {
    expect(sumShares(shares).total).toBe(total);
  });

  it("stays exact far beyond Number.MAX_SAFE_INTEGER", () => {
    expect(sumShares(["99999999999999999999999", "0.0000000001", "2"])).toEqual(
      { total: "100000000000000000000001.0000000001", status: "over" },
    );
  });

  it('reads "+0.5" and "01" as their values', () => {
    expect(sumShares(["+0.5"])).toEqual({ total: "0.5", status: "under" });
    expect(sumShares(["01"])).toEqual({ total: "1", status: "exact" });
  });

  it("throws on a negative share, even when the sum is positive", () => {
    expect(() => sumShares(["1", "-0.5"])).toThrow(
      new Error('expected a non-negative share of the grant (got "-0.5")'),
    );
  });

  it("throws on a share that is not a Numeric", () => {
    expect(() => sumShares(["0.5", "1/3"])).toThrow(
      new Error('expected an OCF Numeric string (got "1/3")'),
    );
  });
});
