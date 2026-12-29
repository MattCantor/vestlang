import { describe, it, expect } from "vitest";
import {
  CONTINGENT_START_SENTINEL,
  isContingentStartSentinel,
} from "../src/contingent-start";

describe("isContingentStartSentinel", () => {
  it("is true for the reserved sentinel value", () => {
    expect(isContingentStartSentinel(CONTINGENT_START_SENTINEL)).toBe(true);
    expect(isContingentStartSentinel("9999-12-31")).toBe(true);
  });

  it("is false for an ordinary date", () => {
    expect(isContingentStartSentinel("2025-01-01")).toBe(false);
    // A neighbouring real far-future date is not reserved.
    expect(isContingentStartSentinel("9999-12-30")).toBe(false);
  });
});
