// An oversized schedule can be refused by vestlang before it is resolved, or by the
// compiler's template validator, and a malformed template by the evaluator or by
// `compile`. Each side writes its own error text. The same problem should read the
// same way wherever it is caught, so these tests compare the two.

import { describe, it, expect } from "vitest";
import { compile, validateVestingScheduleTemplate } from "@vestlang/core";
import { installmentCapMessage } from "@vestlang/utils";
import { MAX_INSTALLMENTS } from "@vestlang/vesting-math";
import { assertValidTemplate } from "../src/resolve/assert-template";
import { mkTemplate } from "./helpers";

const messageThrownBy = (run: () => unknown): string => {
  try {
    run();
  } catch (e) {
    return (e as Error).message;
  }
  throw new Error("expected a throw");
};

const monthly = (order: number, occurrences: number) => ({
  order,
  schedule: { occurrences, period: 1, period_type: "MONTHS" as const },
  percentage: "0.5",
});

describe("vestlang's template errors read the same as the engine's", () => {
  it("for a template with too many installments", () => {
    const template = mkTemplate("over-cap", [
      monthly(1, MAX_INSTALLMENTS),
      monthly(2, 1),
    ]);

    const { errors } = validateVestingScheduleTemplate(template);

    expect(errors.map((e) => e.message)).toContain(
      installmentCapMessage(MAX_INSTALLMENTS + 1, MAX_INSTALLMENTS),
    );
  });

  it("for a template with several structural problems", () => {
    // No id and no statements: two errors, so the way they are joined is compared
    // as well as the way each is written.
    const template = mkTemplate("", []);
    expect(validateVestingScheduleTemplate(template).errors).toHaveLength(2);

    expect(messageThrownBy(() => assertValidTemplate(template))).toBe(
      messageThrownBy(() =>
        compile(template, 1000, { startDate: "2025-01-01" }),
      ),
    );
  });
});
