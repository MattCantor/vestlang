// Exact-rational arithmetic for shares of a grant.
//
// Shares are computed as exact fractions so that a schedule's installments add up
// to the grant with no float drift. The arithmetic runs in BigInt, on
// `BigRational`, and stays there: the kernel and the allocator carry one from the
// first multiplication to the final round-down to a whole share count.

/**
 * An exact fraction held in plain numbers: how a statement's share of the grant
 * and a cliff's percentage arrive.
 */
export interface Fraction {
  numerator: number; // integer
  denominator: number; // integer >= 1
}

/**
 * An exact fraction held in BigInt. Multiplying a statement's share by its cliff
 * percentage, when both use all ten decimal places, gives components past 2^53,
 * where a plain number starts rounding. The arithmetic below returns every result
 * reduced, so the components can't grow without bound over a long schedule.
 * Denominators are always positive; a negative value carries its sign on the
 * numerator.
 */
export interface BigRational {
  numerator: bigint;
  denominator: bigint;
}

const bigGcd = (a: bigint, b: bigint): bigint => {
  let x = a < 0n ? -a : a;
  let y = b < 0n ? -b : b;
  while (y !== 0n) {
    [x, y] = [y, x % y];
  }
  return x || 1n;
};

export const bigReduce = (
  numerator: bigint,
  denominator: bigint,
): BigRational => {
  const g = bigGcd(numerator, denominator);
  return { numerator: numerator / g, denominator: denominator / g };
};

/** Widen to BigInt. The components are taken as they are, not reduced. */
export const toBigRational = (f: Fraction): BigRational => ({
  numerator: BigInt(f.numerator),
  denominator: BigInt(f.denominator),
});

export const BIG_ZERO: BigRational = { numerator: 0n, denominator: 1n };
export const BIG_ONE: BigRational = { numerator: 1n, denominator: 1n };

export const bigMul = (a: BigRational, b: BigRational): BigRational =>
  bigReduce(a.numerator * b.numerator, a.denominator * b.denominator);

export const bigAdd = (a: BigRational, b: BigRational): BigRational =>
  bigReduce(
    a.numerator * b.denominator + b.numerator * a.denominator,
    a.denominator * b.denominator,
  );

export const bigSub = (a: BigRational, b: BigRational): BigRational =>
  bigReduce(
    a.numerator * b.denominator - b.numerator * a.denominator,
    a.denominator * b.denominator,
  );
