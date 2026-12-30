import { describe, it, expect } from "vitest";
import { MAX_INSTALLMENTS, installmentCapMessage } from "../src/limits";

describe("installmentCapMessage", () => {
  // The template validator's error for a template over the cap. Pin its wording,
  // and that it quotes the real limit.
  it("names the offending total and the shared MAX_INSTALLMENTS limit", () => {
    expect(installmentCapMessage(12_345)).toBe(
      `schedule expands to 12345 installments, exceeds the limit of ${MAX_INSTALLMENTS}`,
    );
  });
});
