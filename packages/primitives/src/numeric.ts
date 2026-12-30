// Reading the decimals a stored template holds.
//
// A template writes each percentage as an OCF `Numeric`: a decimal string with at
// most ten places. The engine computes in exact fractions, so every stored
// percentage is read here, digit by digit in BigInt and never through a float.

import type { OCFNumeric } from "@open-captable/ocf-types";
import { bigReduce, type BigRational, type Fraction } from "./fractions.js";

/**
 * The pattern OCF's schema declares for a `Numeric`. OCF's package ships only
 * types, so it is restated here. A string, so that a caller can build its own
 * `RegExp` from it.
 */
export const NUMERIC_PATTERN_SOURCE = "^[+-]?[0-9]+(\\.[0-9]{1,10})?$";

const NUMERIC_PATTERN = new RegExp(NUMERIC_PATTERN_SOURCE);

// The type says string, but a stored template is outside data, and `test` would
// coerce a number to a string and accept it.
const isNumeric = (value: unknown): value is OCFNumeric =>
  typeof value === "string" && NUMERIC_PATTERN.test(value);

// Split a Numeric into the exact value scaledValue / scale, where scale is ten to
// the number of decimal places written. The looser forms the pattern allows are
// read as their value: "+3" is 3, "01" is 1, and "-0.5" is negative. A caller that
// has no use for a negative value checks for one itself.
const parseDecimal = (
  decimal: string,
): { scaledValue: bigint; scale: bigint } => {
  if (!isNumeric(decimal)) {
    throw new Error(
      `expected an OCF Numeric string (got ${JSON.stringify(decimal)})`,
    );
  }
  const negative = decimal.startsWith("-");
  const unsigned = decimal.replace(/^[+-]/, "");
  const [intPart, fracPart = ""] = unsigned.split(".");
  const magnitude = BigInt(intPart + fracPart);
  return {
    scaledValue: negative ? -magnitude : magnitude,
    scale: 10n ** BigInt(fracPart.length),
  };
};

const readReduced = (n: OCFNumeric): BigRational => {
  const { scaledValue, scale } = parseDecimal(n);
  return bigReduce(scaledValue, scale);
};

const MAX_SAFE = BigInt(Number.MAX_SAFE_INTEGER);

// Whether a reduced Numeric is too large for plain numbers to hold exactly. Only
// the numerator can be: ten decimal places cap the denominator at 10^10.
const exceedsSafeInteger = ({ numerator }: BigRational): boolean =>
  numerator > MAX_SAFE || numerator < -MAX_SAFE;

const toFraction = (r: BigRational): Fraction => ({
  numerator: Number(r.numerator),
  denominator: Number(r.denominator),
});

/**
 * Read a Numeric as its exact fraction in lowest terms: "0.3333" is 3333/10000,
 * "0.25" is 1/4, "-0.5" is -1/2. Throws on a string that is not a Numeric, and on
 * a value too large for a `Fraction` to hold exactly.
 */
export const numericToFraction = (n: OCFNumeric): Fraction => {
  const reduced = readReduced(n);
  if (exceedsSafeInteger(reduced)) {
    throw new Error(
      `Numeric ${JSON.stringify(n)} reduces to ` +
        `${reduced.numerator}/${reduced.denominator}, which exceeds ` +
        `Number.MAX_SAFE_INTEGER and can't be held exactly as a Fraction`,
    );
  }
  return toFraction(reduced);
};

/**
 * `numericToFraction` for input that hasn't been checked yet: returns null where
 * that one throws. "99999999999999999999" is null too. It is a valid Numeric, but
 * too large for a `Fraction`.
 */
export const tryNumericToFraction = (n: OCFNumeric): Fraction | null => {
  if (!isNumeric(n)) return null;
  const reduced = readReduced(n);
  return exceedsSafeInteger(reduced) ? null : toFraction(reduced);
};

const MAX_PLACES = 10;

// A Numeric has at most ten decimal places, so it is always a whole number of
// 10^-10 units. This is how many of those units make 1.
const GRID = 10n ** BigInt(MAX_PLACES);

const shareUnits = (share: string): bigint => {
  const { scaledValue, scale } = parseDecimal(share);
  if (scaledValue < 0n) {
    throw new Error(
      `expected a non-negative share of the grant (got "${share}")`,
    );
  }
  return scaledValue * (GRID / scale);
};

// Write a non-negative count of 10^-10 units with no trailing zeros and no
// needless point. The digits are padded so that a value below 1 keeps its leading
// "0.". The zeros are trimmed while the point is still there, which stops the trim
// from eating a whole number's own zeros ("20.0000000000" is "20", not "2").
const renderUnits = (units: bigint): OCFNumeric => {
  const digits = units.toString().padStart(MAX_PLACES + 1, "0");
  const decimal = `${digits.slice(0, -MAX_PLACES)}.${digits.slice(-MAX_PLACES)}`;
  return decimal.replace(/0+$/, "").replace(/\.$/, "");
};

/**
 * Add up shares of a grant and say whether they come to more than, less than or
 * exactly the whole of it. The sum is exact however large the shares are. Throws
 * on a share that is not a Numeric or is negative.
 */
export const sumShares = (
  shares: readonly string[],
): {
  /** Exact sum, as an OCF Numeric in minimal form ("1", "1.5", "0.75"). */
  total: OCFNumeric;
  /** Where `total` sits against exactly 1. */
  status: "over" | "under" | "exact";
} => {
  const units = shares.reduce((sum, share) => sum + shareUnits(share), 0n);
  return {
    total: renderUnits(units),
    status: units > GRID ? "over" : units < GRID ? "under" : "exact",
  };
};
