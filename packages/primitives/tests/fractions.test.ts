import { describe, it, expect } from "vitest";
import {
  bigAdd,
  bigMul,
  bigReduce,
  bigSub,
  BIG_ONE,
  BIG_ZERO,
  toBigRational,
  type BigRational,
} from "../src/fractions";

const br = (numerator: bigint, denominator: bigint): BigRational => ({
  numerator,
  denominator,
});

describe("bigReduce", () => {
  it("reduces to lowest terms", () => {
    expect(bigReduce(6n, 4n)).toEqual(br(3n, 2n));
    expect(bigReduce(3n, 2n)).toEqual(br(3n, 2n));
  });

  it("writes every zero as 0/1", () => {
    expect(bigReduce(0n, 48n)).toEqual(br(0n, 1n));
  });

  it("keeps a negative sign on the numerator", () => {
    expect(bigReduce(-6n, 4n)).toEqual(br(-3n, 2n));
  });
});

describe("toBigRational", () => {
  it("widens the components without reducing them", () => {
    expect(toBigRational({ numerator: 2, denominator: 4 })).toEqual(br(2n, 4n));
  });
});

describe("bigAdd", () => {
  it("returns a reduced sum", () => {
    expect(bigAdd(br(1n, 4n), br(1n, 4n))).toEqual(br(1n, 2n));
    expect(bigAdd(br(1n, 3n), br(1n, 6n))).toEqual(br(1n, 2n));
  });

  it("leaves a value unchanged when zero is added", () => {
    expect(bigAdd(BIG_ZERO, br(3n, 8n))).toEqual(br(3n, 8n));
  });

  it("stays exact when the cross products pass 2^53", () => {
    // Two different primes just below 2^53, so nothing cancels.
    const p = 9_007_199_254_740_881n;
    const q = 9_007_199_254_740_847n;
    expect(bigAdd(br(1n, p), br(1n, q))).toEqual(
      br(18_014_398_509_481_728n, p * q),
    );
  });
});

describe("bigSub", () => {
  it("subtracts to a reduced positive result", () => {
    expect(bigSub(br(3n, 4n), br(1n, 4n))).toEqual(br(1n, 2n));
  });

  it("goes negative when the subtrahend is larger, carrying the sign on the numerator", () => {
    expect(bigSub(br(1n, 4n), br(1n, 2n))).toEqual(br(-1n, 4n));
  });
});

describe("bigMul", () => {
  it("returns a reduced product", () => {
    expect(bigMul(br(2n, 3n), br(3n, 4n))).toEqual(br(1n, 2n));
  });

  it("leaves a value unchanged when multiplied by one", () => {
    expect(bigMul(BIG_ONE, br(3n, 8n))).toEqual(br(3n, 8n));
  });

  it("stays exact when the products pass 2^53", () => {
    // A third of a third, both written to ten places.
    const third = br(3_333_333_333n, 10_000_000_000n);
    expect(bigMul(third, third)).toEqual(
      br(11_111_111_108_888_888_889n, 100_000_000_000_000_000_000n),
    );
  });
});
