// Warns when storing percentages to ten decimal places changes how many shares a
// statement gets.
//
// A template holds each statement's share of the grant as a ten-place decimal, and
// the compiler delivers from those decimals. Up to a few billion shares the rounding
// is too small to matter; past that, a fraction like 1/3 can come out whole shares
// away from what the author wrote.
//
// The comparison is about how many shares each statement gets in all. It says
// nothing about which of the statement's installments the difference lands on.

import type { Finding, Fraction } from "@vestlang/types";
import { classifyAllocation, fracSum } from "@vestlang/utils";
import { claimAllocator } from "../claims.js";

/** One warning per statement whose share count differs between `stored` and `exact`,
 *  the two lists holding each statement's fraction of the grant in program order. */
export const storedPercentageRoundingFindings = (
  stored: Fraction[],
  exact: Fraction[],
  grantQuantity: number,
): Finding[] => {
  // The allocator stops at the grant and the compiler doesn't, so past 100% these
  // counts wouldn't be the delivered ones. Such a schedule is already invalid, and
  // the over-allocation error says so.
  if (classifyAllocation(fracSum(exact)) === "over") return [];

  // Every statement draws from both running totals, including those that agree: a
  // statement's count is the step between two totals, never its own decimal floored.
  const drawStored = claimAllocator(grantQuantity);
  const drawExact = claimAllocator(grantQuantity);
  return exact.flatMap((fraction, i): Finding[] => {
    const shares = drawStored(stored[i]);
    const exactShares = drawExact(fraction);
    if (shares === exactShares) return [];
    return [
      {
        kind: "stored-percentage-rounding",
        severity: "warning",
        shares,
        exactShares,
        path: ["statements", i],
      },
    ];
  });
};
