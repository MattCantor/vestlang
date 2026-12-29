import { describe, it, expect } from "vitest";
import type { PersistedArtifact } from "@vestlang/evaluator";
import { runRehydrate } from "../src/persist.js";

// Rehydrate re-checks a stored template's allocation before projecting it. These
// are stored percentages a hand-edited or foreign artifact could carry; each has
// to come back as a refusal, never as an uncaught error.

const artifactWith = (...percentages: string[]): PersistedArtifact => ({
  template: {
    object_type: "VESTING_TERMS",
    id: "t1",
    statements: percentages.map((percentage, i) => ({
      order: i + 1,
      schedule: { occurrences: 1, period: 12, period_type: "MONTHS" },
      percentage,
    })),
  },
  runtime: { grantDate: "2025-01-01", startDate: "2025-01-01" },
});

const refusal = (...percentages: string[]): string => {
  const r = runRehydrate({
    artifact: artifactWith(...percentages),
    grant_quantity: 1000,
  });
  if (r.ok) throw new Error("expected rehydrate to refuse");
  return r.error.ruleId;
};

describe("runRehydrate's allocation check on unusual stored percentages", () => {
  it("refuses a negative percentage as malformed", () => {
    expect(refusal("-0.5")).toBe("rehydrate-malformed-percentage");
    // Even where the signed sum would have come to exactly the whole grant.
    expect(refusal("1.5", "-0.5")).toBe("rehydrate-malformed-percentage");
  });

  it("refuses a percentage that is not a Numeric as malformed", () => {
    expect(refusal("half")).toBe("rehydrate-malformed-percentage");
  });

  it("refuses a total too large to hold as a fraction as malformed", () => {
    expect(refusal("99999999999999999999", "0.5")).toBe(
      "rehydrate-malformed-percentage",
    );
  });

  it("calls a huge but exactly summable total what it is: over-allocation", () => {
    // One share is too large to hold as a fraction on its own; the total is not.
    expect(refusal("1000000.0000000001", "0.9999999999")).toBe(
      "rehydrate-over-allocation",
    );
    // Every share fits on its own, and so does the total, but a running sum
    // taken fraction by fraction would not.
    expect(
      refusal("600000.0000000001", "600000.0000000002", "0.9999999997"),
    ).toBe("rehydrate-over-allocation");
  });
});
