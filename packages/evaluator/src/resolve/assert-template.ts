import type { OCFVestingTermsV2 } from "@vestlang/types";
import { validateVestingScheduleTemplate } from "@vestlang/core";

/**
 * Throws one Error listing every structural problem in a template: a missing or
 * malformed field, a duplicate statement order, too many installments.
 *
 * It says nothing about how much of the grant the template allocates. Two
 * statements that add up to 150% pass; `templateAllocation` in `@vestlang/core` is
 * the check for that.
 */
export const assertValidTemplate = (template: OCFVestingTermsV2): void => {
  const { structurallyValid, errors } =
    validateVestingScheduleTemplate(template);
  if (structurallyValid) return;
  const lines = errors.map(({ path, message }) => `  - ${path}: ${message}`);
  throw new Error(`Invalid VestingScheduleTemplate:\n${lines.join("\n")}`);
};
