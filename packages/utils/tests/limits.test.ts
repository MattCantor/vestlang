import { describe, it, expect } from "vitest";
import { installmentCapMessage } from "../src/limits";

describe("installmentCapMessage", () => {
  it("names the total and the limit it was given", () => {
    expect(installmentCapMessage(750, 500)).toBe(
      "schedule expands to 750 installments, exceeds the limit of 500",
    );
  });
});
