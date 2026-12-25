import { beforeEach, describe, expect, it, vi } from "vitest";
import { inferSchedule } from "@vestlang/inferrer";
import { TOOLS, ToolError } from "../src/index.js";

vi.mock("@vestlang/inferrer", async (original) => {
  const actual = await original<typeof import("@vestlang/inferrer")>();
  return { ...actual, inferSchedule: vi.fn(actual.inferSchedule) };
});

/** Runs a handler directly, past its input schema, and returns what it threw. */
function thrownBy(name: string, input: Record<string, unknown>): unknown {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool named ${name}`);
  try {
    tool.handler(input);
  } catch (err: unknown) {
    return err;
  }
  throw new Error(`${name} did not throw`);
}

describe("vestlang_stringify", () => {
  it("throws a ToolError for an AST that is not a program", () => {
    const err = thrownBy("vestlang_stringify", { ast: {} });
    expect(err).toBeInstanceOf(ToolError);
    expect((err as ToolError).message).toMatch(
      /^Stringify failed: .*Pass a Statement or Program from vestlang_compile\.$/s,
    );
  });
});

describe("vestlang_infer_schedule", () => {
  beforeEach(() => {
    vi.mocked(inferSchedule).mockClear();
  });

  it("passes on the inferrer's own message when the input breaks its contract", () => {
    const err = thrownBy("vestlang_infer_schedule", { tranches: [] });
    expect(err).toBeInstanceOf(ToolError);
    expect((err as ToolError).message).toBe(
      "Inference failed: tranches must not be empty.",
    );
  });

  it("keeps the text of an internal failure to itself", () => {
    vi.mocked(inferSchedule).mockImplementationOnce(() => {
      throw new TypeError("cannot read 'kind' of undefined");
    });
    const err = thrownBy("vestlang_infer_schedule", {
      tranches: [{ date: "2025-01-01", amount: 100 }],
    });
    expect(err).toBeInstanceOf(ToolError);
    expect((err as ToolError).message).toBe(
      "Inference failed: could not infer a schedule from the provided tranches.",
    );
  });
});
