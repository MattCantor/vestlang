// Vestlang writes percentages with `@vestlang/utils` and the engine reads them with
// `@vestlang/vesting-math`. Each package has its own decimal parser and its own copy
// of the Numeric pattern, so these tests hold the two to the same answers.

import { describe, it, expect } from "vitest";
import { templateAllocation } from "@vestlang/core";
import {
  NUMERIC_PATTERN_SOURCE as ENGINE_PATTERN_SOURCE,
  numericToFraction,
  tryNumericToFraction,
  type BigRational,
  type Fraction,
} from "@vestlang/vesting-math";
import { NUMERIC_PATTERN_SOURCE } from "@vestlang/types";
import {
  apportionStored,
  fractionToNumeric,
  parseDecimal,
} from "@vestlang/utils";

const f = (numerator: number, denominator: number): Fraction => ({
  numerator,
  denominator,
});

describe("a fraction written by vestlang and read back by the engine", () => {
  it.each<[string, Fraction, Fraction]>([
    ["0", f(0, 1), f(0, 1)],
    ["1", f(1, 1), f(1, 1)],
    ["1/2", f(1, 2), f(1, 2)],
    ["1/4", f(1, 4), f(1, 4)],
    // Exactly ten places: 0.0009765625.
    ["1/1024", f(1, 1024), f(1, 1024)],
    // Eleven places, so it is stored rounded up: 0.0004882813.
    ["1/2048", f(1, 2048), f(4_882_813, 10_000_000_000)],
    // Repeating decimals, also rounded up in the tenth place.
    ["1/3", f(1, 3), f(1_666_666_667, 5_000_000_000)],
    ["2/3", f(2, 3), f(6_666_666_667, 10_000_000_000)],
    ["1/7", f(1, 7), f(1_428_571_429, 10_000_000_000)],
  ])("%s", (_name, written, expected) => {
    expect(numericToFraction(fractionToNumeric(written))).toEqual(expected);
  });
});

// A stored template holds rounded decimals, not the fractions its author wrote.
// The rounding must not move a schedule across the 100% line.
describe("reading the decimals the apportionment actually stores", () => {
  const statusOf = (...fractions: Fraction[]) =>
    templateAllocation({
      object_type: "VESTING_TERMS",
      id: "stored",
      statements: apportionStored(fractions).map((percentage, i) => ({
        order: i + 1,
        schedule: { occurrences: 1, period: 12, period_type: "MONTHS" },
        percentage,
      })),
    }).status;

  it("still reads a 100% schedule as fully allocated", () => {
    expect(statusOf(f(1, 3), f(1, 3), f(1, 3))).toBe("exact");
  });

  it("still reads an over-allocating schedule as over", () => {
    expect(statusOf(f(3, 5), f(3, 5))).toBe("over");
  });

  it("still reads a schedule that leaves shares unvested as under", () => {
    expect(statusOf(f(1, 3))).toBe("under");
  });
});

describe("the two decimal parsers", () => {
  it.each([["0.5"], ["+0.5"], ["-0.5"], ["01"], ["1.0000000000"]])(
    "both accept %j and read the same value",
    (value) => {
      const { scaledValue, scale } = parseDecimal(value);
      const read = tryNumericToFraction(value);
      expect(read).not.toBeNull();
      const engine: BigRational = {
        numerator: BigInt(read!.numerator),
        denominator: BigInt(read!.denominator),
      };
      expect(scaledValue * engine.denominator).toBe(engine.numerator * scale);
    },
  );

  it.each([
    ["1.00000000000"], // eleven places
    [".5"],
    ["1."],
    [""],
    ["1e3"],
    [" 1"],
    ["half"],
  ])("both reject %j", (value) => {
    expect(() => parseDecimal(value)).toThrow();
    expect(tryNumericToFraction(value)).toBeNull();
  });

  it("both accept an oversized Numeric, which only a Fraction can't hold", () => {
    const oversized = "99999999999999999999";
    expect(parseDecimal(oversized).scaledValue).toBe(99999999999999999999n);
    expect(tryNumericToFraction(oversized)).toBeNull();
    // The refusal is about size, not about the string being malformed.
    expect(() => numericToFraction(oversized)).toThrow(/MAX_SAFE_INTEGER/);
  });

  it("use the same pattern", () => {
    expect(ENGINE_PATTERN_SOURCE).toBe(NUMERIC_PATTERN_SOURCE);
  });
});
