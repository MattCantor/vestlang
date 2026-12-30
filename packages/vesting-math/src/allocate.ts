// Exact-rational, integer-emitting allocation under CUMULATIVE_ROUND_DOWN — the
// engine's single allocation mode. Two entry points share one implementation:
//
//   allocateExact   The per-step telescoping primitive: a running cumulative
//                   fraction plus vestedSoFar. compile drives one cumulative
//                   across the whole ordered template through it, and the
//                   evaluator's events-only/unresolved rendering reuses it.
//   allocateVector  The N-way even split. Exact-rational replacement for the
//                   legacy float `allocateQuantity`.
//
// Both round through cumulativeRoundDown, which does the division in BigInt.

import type { BigRational } from "./fractions.js";

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

/**
 * The whole shares vested once `cumulativeFraction` of the grant has accrued,
 * rounding the running total down. This is OCF's cumulative round-down allocation
 * (`CUMULATIVE_ROUND_DOWN`).
 *
 * The fraction may be more than one. A template can allocate more than the whole
 * grant and still compile, with the excess reported separately, so the result can
 * be larger than `totalShares`.
 *
 * Throws when:
 *   - `totalShares` is not a safe integer,
 *   - the fraction's denominator is below one,
 *   - the result is outside the safe-integer range, where a Number could no longer
 *     hold it exactly.
 *
 * A negative share count is not rejected, and its result rounds toward zero rather
 * than down: -100 shares at 1/3 gives -33.
 */
export const cumulativeRoundDown = (
  totalShares: number,
  cumulativeFraction: BigRational,
): number => {
  // Number.isInteger would let 2^53 + 2 through, and a Number that large may
  // already have been rounded. Checking here also gives a fractional share count a
  // readable error instead of BigInt's RangeError.
  if (!Number.isSafeInteger(totalShares)) {
    throw new Error(`share count must be a safe integer (got ${totalShares})`);
  }
  // A valid rational has a positive denominator; reject anything else loudly
  // rather than letting BigInt throw an opaque "Division by zero". Callers
  // upstream never build such a rational, so this guards the public boundary.
  if (cumulativeFraction.denominator < 1n) {
    throw new Error(
      `the cumulative fraction's denominator must be at least 1 (got ${cumulativeFraction.denominator})`,
    );
  }
  const total = BigInt(totalShares);
  const q =
    (total * cumulativeFraction.numerator) / cumulativeFraction.denominator;
  const magnitude = q < 0n ? -q : q;
  if (magnitude > MAX_SAFE) {
    throw new Error(
      `shares vested (${q}) exceed Number.MAX_SAFE_INTEGER; ` +
        `the grant or schedule is too large to allocate exactly`,
    );
  }
  return Number(q);
};

/**
 * The per-step amount for cumulative round-down allocation: floor(totalShares ×
 * cumulative) − vestedSoFar, where `cumulative` is the running exact BigInt
 * rational fraction-of-grant scheduled through this step. Added to vestedSoFar
 * across steps, the amounts telescope to exactly totalShares once cumulative
 * hits 1/1.
 */
export const allocateExact = (
  totalShares: number,
  cumulative: BigRational,
  vestedSoFar: number,
): number => cumulativeRoundDown(totalShares, cumulative) - vestedSoFar;

/**
 * Split an integer quantity evenly across N installments (cumulative round-down):
 * loop allocateExact with cumulative = (i+1)/n.
 */
export const allocateVector = (quantity: number, n: number): number[] => {
  if (n <= 0) return [];

  const out = new Array<number>(n).fill(0);
  let vestedSoFar = 0;
  const den = BigInt(n);
  for (let i = 0; i < n; i++) {
    const amt = allocateExact(
      quantity,
      { numerator: BigInt(i + 1), denominator: den },
      vestedSoFar,
    );
    out[i] = amt;
    vestedSoFar += amt;
  }
  return out;
};
