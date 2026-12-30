// Vestlang's policy on a schedule that doesn't allocate exactly the whole grant.
// Two paths reach it: a live resolution, which still holds each statement's exact
// fraction, and a stored template, for which @vestlang/core reports only the
// total. Both end in `allocationFindingsFromFractions`, so they can't drift on
// where the boundary sits or what the finding looks like.
//
// Over the grant is an error — a grant can never vest more than 100% of itself.
// Under the grant is only a warning: leaving some of the grant unvested is a legal
// thing to write, just usually worth a heads-up.
//
// The `["Program"]` path is the AST node-path the resolution-path callers want;
// it's inert for a stored template (which carries no AST), but harmless there
// since downstream formatting reads only kind/sum/severity.

import type { TemplateAllocation } from "@vestlang/core";
import type { Finding, Fraction } from "@vestlang/types";
import { numericToFraction } from "@vestlang/vesting-math";
import { classifyAllocation, fracSum } from "@vestlang/utils";

export const allocationFindingsFromFractions = (
  fractions: Fraction[],
  totalShares: number,
): Finding[] => {
  const sum = fracSum(fractions);
  const where = classifyAllocation(sum);
  if (where === "over") {
    // Over-allocation is a grant-independent ratio, so it fires even at zero
    // shares — where only PORTION sums can still exceed the grant, since QUANTITY
    // amounts have already lowered to ZERO.
    return [
      { kind: "over-allocation", severity: "error", sum, path: ["Program"] },
    ];
  }
  if (where === "under" && totalShares !== 0) {
    // Under-allocation is moot against a zero-share grant — nothing left to leave
    // unvested — so gate it there.
    return [
      { kind: "under-allocation", severity: "warning", sum, path: ["Program"] },
    ];
  }
  return [];
};

/**
 * The findings for a stored template, from the allocation `templateAllocation`
 * reported. Works from the total rather than the reported status, to keep the
 * verdict in the one function above. Throws if the total is too large to hold as a
 * `Fraction`.
 */
export const findingsFromTemplateAllocation = (
  allocation: TemplateAllocation,
  totalShares: number,
): Finding[] =>
  allocationFindingsFromFractions(
    [numericToFraction(allocation.total)],
    totalShares,
  );
