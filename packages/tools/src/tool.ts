import type { z } from "zod";

/** Every payload says whether the tool answered or refused. */
export interface ToolPayload {
  ok: boolean;
}

/** Behaviour hints for a host deciding how freely to call a tool. */
export interface ToolAnnotations {
  readOnlyHint: boolean;
  destructiveHint: boolean;
  idempotentHint: boolean;
  openWorldHint: boolean;
}

/**
 * One vestlang tool, described without reference to the surface that offers it.
 *
 * A caller parses its arguments with `inputSchema` and hands the result to
 * `handler`, which returns the plain payload or throws a `ToolError`.
 */
export interface ToolDefinition<Shape extends z.ZodRawShape = z.ZodRawShape> {
  name: string;
  title: string;
  description: string;
  inputSchema: z.ZodObject<Shape>;
  annotations: ToolAnnotations;
  // Method syntax on purpose: its parameter is checked bivariantly, which is what
  // lets tools with different inputs sit in one list.
  handler(input: z.output<z.ZodObject<Shape>>): ToolPayload;
}

/**
 * Types a handler's input from the schema beside it, then forgets the specifics
 * so the entry fits the table. `Payload` is inferred only so a handler can return
 * an object literal with more in it than `ok`.
 */
export function defineTool<
  Shape extends z.ZodRawShape,
  Payload extends ToolPayload,
>(
  tool: ToolDefinition<Shape> & {
    handler(input: z.output<z.ZodObject<Shape>>): Payload;
  },
): ToolDefinition {
  return tool;
}
