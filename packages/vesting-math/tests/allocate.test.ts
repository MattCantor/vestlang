import { describe, it, expect } from "vitest";
import { allocateExact, cumulativeRoundDown } from "../src/allocate";

describe("allocateExact + cumulativeRoundDown", () => {
  it("cumulativeRoundDown floors totalShares × fraction exactly", () => {
    expect(cumulativeRoundDown(100, { numerator: 1n, denominator: 3n })).toBe(
      33,
    );
    expect(cumulativeRoundDown(100, { numerator: 1n, denominator: 1n })).toBe(
      100,
    );
  });

  it("allocateExact round-down telescopes via vestedSoFar", () => {
    // first step of 100/3: floor(100/3) - 0 = 33
    expect(allocateExact(100, { numerator: 1n, denominator: 3n }, 0)).toBe(33);
    // second cumulative 2/3: floor(66.67) - 33 = 66 - 33 = 33
    expect(allocateExact(100, { numerator: 2n, denominator: 3n }, 33)).toBe(33);
  });

  it("rejects a degenerate (denominator < 1) fraction with a clear error", () => {
    // A 1/0 fraction would otherwise throw an opaque BigInt "Division by zero";
    // the precondition names what's wrong instead.
    const run = () =>
      cumulativeRoundDown(5, { numerator: 1n, denominator: 0n });
    expect(run).toThrow(/denominator must be at least 1/);
    expect(run).not.toThrow(/cumulativeRoundDown/);
  });
});

// The bound sits on the quotient, not the cumulative — an over-allocating
// template compiles under an error finding, so cumulative > 1 is legal input
// and only a quotient Number() would round gets refused.
describe("cumulativeRoundDown — enforced cast bounds", () => {
  it("accepts an over-1 cumulative while the quotient fits", () => {
    expect(cumulativeRoundDown(100, { numerator: 3n, denominator: 2n })).toBe(
      150,
    );
  });

  it("accepts a negative share count and rounds it toward zero", () => {
    expect(cumulativeRoundDown(-100, { numerator: 1n, denominator: 3n })).toBe(
      -33,
    );
  });

  it("rejects an unsafe-integer totalShares (2^53 passes Number.isInteger)", () => {
    const run = () =>
      cumulativeRoundDown(2 ** 53, { numerator: 1n, denominator: 1n });
    expect(run).toThrow(/share count must be a safe integer/);
    expect(run).not.toThrow(/cumulativeRoundDown/);
  });

  it("rejects a fractional totalShares with a named error, not a BigInt RangeError", () => {
    const run = () =>
      cumulativeRoundDown(1.5, { numerator: 1n, denominator: 1n });
    expect(run).toThrow(/share count must be a safe integer/);
    expect(run).not.toThrow(/cumulativeRoundDown/);
  });

  it("refuses a quotient past MAX_SAFE_INTEGER instead of letting Number() round", () => {
    // floor(9007199254740990 × 3/2) = 13510798882111485 is odd and above 2^53, so
    // Number() would round it to an even neighbor.
    const run = () =>
      cumulativeRoundDown(9_007_199_254_740_990, {
        numerator: 3n,
        denominator: 2n,
      });
    expect(run).toThrow(/shares vested \(/);
    expect(run).not.toThrow(/cumulativeRoundDown/);
  });

  it("passes the largest legal quotient through exactly", () => {
    expect(
      cumulativeRoundDown(Number.MAX_SAFE_INTEGER, {
        numerator: 1n,
        denominator: 1n,
      }),
    ).toBe(Number.MAX_SAFE_INTEGER);
  });
});
