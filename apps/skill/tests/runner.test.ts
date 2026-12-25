import type { ToolDefinition } from "@vestlang/tools";
import { describe, expect, it, vi } from "vitest";
import { z } from "zod";
import { run } from "../src/runner.js";

const build = { version: "1.2.3", commit: "abc1234" };

const tool = (handler: ToolDefinition["handler"]): ToolDefinition => ({
  name: "fake",
  title: "Fake",
  description: "A tool for these tests.",
  inputSchema: z.object({}),
  annotations: {
    readOnlyHint: true,
    destructiveHint: false,
    idempotentHint: true,
    openWorldHint: false,
  },
  handler,
});

describe("run", () => {
  it("reports an unexpected throw on one line", async () => {
    const broken = tool(() => {
      throw new Error("wires\n  crossed");
    });
    const result = await run(["fake"], {
      readStdin: async () => "{}",
      readFile: async () => "{}",
      build,
      tools: [broken],
    });
    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "fake failed: wires crossed\n",
    });
  });

  it("reports a schema that throws the same way", async () => {
    const inputSchema = z.object({}).transform(() => {
      throw new Error("bad\nschema");
    });
    const result = await run(["fake"], {
      readStdin: async () => "{}",
      readFile: async () => "{}",
      build,
      tools: [
        {
          ...tool(() => ({ ok: true })),
          inputSchema: inputSchema as unknown as ToolDefinition["inputSchema"],
        },
      ],
    });
    expect(result).toEqual({
      exitCode: 1,
      stdout: "",
      stderr: "unexpected failure: bad schema\n",
    });
  });

  it("runs nothing when any element of an array is invalid", async () => {
    const handler = vi.fn(() => ({ ok: true }));
    const result = await run(["fake"], {
      readStdin: async () => "[{}, 1]",
      readFile: async () => "",
      build,
      tools: [tool(handler)],
    });
    expect(result.exitCode).toBe(2);
    expect(handler).not.toHaveBeenCalled();
  });

  it.each([
    { args: ["fake"], stdinReads: 1, fileReads: 0 },
    { args: ["fake", "input.json"], stdinReads: 0, fileReads: 1 },
    { args: ["unknown"], stdinReads: 0, fileReads: 0 },
    { args: ["--describe", "fake"], stdinReads: 0, fileReads: 0 },
    { args: ["--list"], stdinReads: 0, fileReads: 0 },
    { args: ["--version"], stdinReads: 0, fileReads: 0 },
  ])("reads only the input $args asks for", async (expected) => {
    const readStdin = vi.fn(async () => "{}");
    const readFile = vi.fn(async () => "{}");
    await run(expected.args, {
      readStdin,
      readFile,
      build,
      tools: [tool(() => ({ ok: true }))],
    });
    expect(readStdin).toHaveBeenCalledTimes(expected.stdinReads);
    expect(readFile).toHaveBeenCalledTimes(expected.fileReads);
  });
});
