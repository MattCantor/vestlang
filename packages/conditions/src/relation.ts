import type { ConstraintTag, OCFDate } from "@vestlang/types";
import { assertNever, eq, gt, lt } from "@vestlang/utils";

// Does `subject` satisfy a single BEFORE/AFTER bound anchored at `base`? This is
// the one per-edge rule both the evaluator (deciding a fired/literal proviso) and
// the linter (deciding whether a date window is empty) lean on, so it lives here
// rather than being re-derived in each.
//
// `strict` is the STRICTLY modifier from the DSL: bare BEFORE/AFTER admit the
// boundary day, STRICTLY excludes it.
//   BEFORE         subject <= base   (STRICTLY: subject < base)
//   AFTER          subject >= base   (STRICTLY: subject > base)
export const satisfiesRelation = (
  relation: ConstraintTag,
  strict: boolean,
  subject: OCFDate,
  base: OCFDate,
): boolean => {
  switch (relation) {
    case "BEFORE":
      return strict
        ? lt(subject, base)
        : lt(subject, base) || eq(subject, base);
    case "AFTER":
      return strict
        ? gt(subject, base)
        : gt(subject, base) || eq(subject, base);
    default:
      // A future third relation lands here as a typecheck error, not a silent pass.
      return assertNever(relation);
  }
};
