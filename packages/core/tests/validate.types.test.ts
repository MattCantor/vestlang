// The structural verdict can't be used as an allocatability claim. The structural result has NO `valid` field: a careless
// consumer can't read shape-validity as "safe to allocate." The type-level
// guards below are checked by `tsc -p tsconfig.lint.json` (the root `typecheck`,
// which pulls in `tests`); the runtime guard runs under vitest.
//
// The expect-error directive on the `.valid` read is the load-bearing assertion —
// if the structural result type ever regrew a `valid` field, the directive goes
// unused and the build fails. The paired positive `toHaveProperty` assertions stop
// the directive from false-passing if the result type silently collapsed to
// `any` / `never` (on which `.valid` would type-check trivially).

import { describe, it, expect, expectTypeOf } from "vitest";
import {
  validateVestingScheduleTemplate,
  validateVestingRuntime,
  validateTemplateAllocatable,
  type ValidationError,
} from "../src/validate";
import type { TemplateAllocation } from "../src/allocation";
import type { VestingRuntime } from "@vestlang/types";
import { template as buildTemplate } from "./helpers";

// Two 0.75 statements sum to 150% — structurally well-formed, over-allocating.
const template = buildTemplate("0.75", "0.75");

const runtime: VestingRuntime = { startDate: "2024-01-01" };

describe("structural verdict has no `valid` field", () => {
  it("exposes structurallyValid + allocation, not valid (type-level)", () => {
    const result = validateVestingScheduleTemplate(template);

    // Positive: the new fields exist on the structural result type. These also
    // prove the type didn't degrade to `any`/`never` (which would make the
    // expect-error directive below false-pass).
    expectTypeOf(result).toHaveProperty("structurallyValid");
    expectTypeOf(result).toHaveProperty("allocation");
    expectTypeOf(result.structurallyValid).toEqualTypeOf<boolean>();
    expectTypeOf(result.allocation).toEqualTypeOf<"not-checked">();

    // The hazard is gone: reading `valid` off the structural result no longer
    // type-checks. (If this ever compiled, the directive would be unused and CI
    // would fail.)
    // @ts-expect-error — the structural verdict deliberately carries no `valid`
    void result.valid;
  });

  it("carries no `valid` property at runtime — only structurallyValid", () => {
    const result = validateVestingScheduleTemplate(template);
    expect(result).not.toHaveProperty("valid");
    expect(result).toHaveProperty("structurallyValid");
    expect(result.allocation).toBe("not-checked");
  });

  it("the runtime and allocatable verdicts KEEP their (distinct) `valid`", () => {
    // Runtime `valid` is the legitimate "inputs ok?" predicate — never overloaded
    // with allocatability, so it stays a real field.
    const runtimeResult = validateVestingRuntime(runtime, template);
    expectTypeOf(runtimeResult.valid).toEqualTypeOf<boolean>();
    expect(runtimeResult).toHaveProperty("valid");

    // The allocatable checker's `valid` is the one that DOES mean "safe to
    // allocate."
    const allocResult = validateTemplateAllocatable(template);
    expectTypeOf(allocResult.valid).toEqualTypeOf<boolean>();
    expect(allocResult).toHaveProperty("valid");
  });
});

describe("the allocatable verdict narrows on structurallyValid", () => {
  type Verdict = ReturnType<typeof validateTemplateAllocatable>;
  type Malformed = Extract<Verdict, { structurallyValid: false }>;
  type WellFormed = Extract<Verdict, { structurallyValid: true }>;

  it("gives a malformed template errors and no allocation", () => {
    expectTypeOf<Malformed["errors"]>().toEqualTypeOf<ValidationError[]>();
    expectTypeOf<Malformed["valid"]>().toEqualTypeOf<false>();
    expectTypeOf<Malformed>().not.toHaveProperty("allocation");
  });

  it("gives a well-formed template an allocation and no errors", () => {
    expectTypeOf<
      WellFormed["allocation"]
    >().toEqualTypeOf<TemplateAllocation>();
    expectTypeOf<WellFormed["valid"]>().toEqualTypeOf<boolean>();
    expectTypeOf<WellFormed>().not.toHaveProperty("errors");
  });
});
