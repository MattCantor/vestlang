// How much of the grant a stored template hands out.

import type { OCFNumeric, OCFVestingTermsV2 } from "@vestlang/types";
import { GRID, parseDecimal, renderGridUnits } from "@vestlang/utils";

export interface TemplateAllocation {
  /** Sum of the statements' shares of the grant, as an exact OCF Numeric. */
  total: OCFNumeric;
  /** Where `total` sits against the whole grant, i.e. against exactly 1. */
  status: "over" | "under" | "exact";
}

/**
 * Add up the statements' shares of the grant and say whether they come to more
 * than, less than or exactly the whole of it. A plain fact: whether over or under
 * is a problem is for the caller to decide. `compile` never asks this question.
 *
 * Cliff percentages don't enter. A cliff's percentage is a share *of its own
 * statement*, not a further claim on the grant.
 *
 * Expects a structurally valid template, and throws on a percentage that is not a
 * Numeric or is negative, or on `statements` that is not an array. If the template
 * hasn't been checked, use `validateTemplateAllocatable`, which reports those as
 * errors instead.
 */
export const templateAllocation = (
  template: OCFVestingTermsV2,
): TemplateAllocation => {
  // A Numeric has at most ten decimal places, so each share is a whole number of
  // grid units. BigInt keeps the sum exact however large the shares are.
  const units = template.statements.reduce(
    (sum, s) => sum + shareUnits(s.percentage),
    0n,
  );
  return {
    total: renderGridUnits(units),
    status: units > GRID ? "over" : units < GRID ? "under" : "exact",
  };
};

const shareUnits = (percentage: OCFNumeric): bigint => {
  const { scaledValue, scale } = parseDecimal(percentage);
  if (scaledValue < 0n) {
    throw new Error(
      `expected a non-negative share of the grant (got "${percentage}")`,
    );
  }
  return scaledValue * (GRID / scale);
};
