import { describe, it, expect } from "vitest";
import type { OCFVestingTermsV2 } from "@open-captable/ocf-types";
import { templateAllocation } from "../src/allocation";
import { validateVestingScheduleTemplate } from "../src/validate";
import { template } from "./helpers";

describe("templateAllocation", () => {
  it.each([
    [["1"], "1", "exact"],
    [["0.5", "0.25"], "0.75", "under"],
    // Each statement fits on its own; only the sum is over.
    [["0.75", "0.75"], "1.5", "over"],
    [["0.3333333333", "0.3333333333", "0.3333333334"], "1", "exact"],
    // One grid unit short of the whole is still short.
    [["0.3333333333", "0.3333333333", "0.3333333333"], "0.9999999999", "under"],
    [["1", "0.0000000001"], "1.0000000001", "over"],
  ])("sums %j to %s, %s", (shares, total, status) => {
    expect(templateAllocation(template(...shares))).toEqual({ total, status });
  });

  it.each([
    [["1.0"], "1", "exact"],
    [["1.50"], "1.5", "over"],
    // The zero in "10" is part of the number, not padding.
    [["5", "5"], "10", "over"],
  ])("writes the total of %j in minimal form, %s", (shares, total, status) => {
    expect(templateAllocation(template(...shares))).toEqual({
      total,
      status,
    });
  });

  it("stays exact when valid shares add up past Number.MAX_SAFE_INTEGER", () => {
    // The total is odd and above 2^54, so no JS number can hold it.
    const t = template("9007199254740991", "9007199254740990");
    expect(validateVestingScheduleTemplate(t).structurallyValid).toBe(true);
    expect(templateAllocation(t)).toEqual({
      total: "18014398509481981",
      status: "over",
    });
  });

  it("throws on a percentage that is not a Numeric", () => {
    expect(() => templateAllocation(template("1/3"))).toThrow(
      /expected an OCF Numeric string/,
    );
  });

  it("throws on a negative percentage, even when the sum is positive", () => {
    expect(() => templateAllocation(template("-0.5"))).toThrow(/non-negative/);
    expect(() => templateAllocation(template("1", "-0.5"))).toThrow(
      /non-negative/,
    );
  });

  it.each([[undefined], [null], [""], [{}]])(
    "throws when statements is %j rather than an array",
    (statements) => {
      const t = { ...template(), statements } as unknown as OCFVestingTermsV2;
      expect(() => templateAllocation(t)).toThrow();
    },
  );
});
