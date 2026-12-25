import type { ToolDefinition } from "@vestlang/tools";
import { z } from "zod";

/** What a caller may send the tool, as JSON Schema. */
export const inputJsonSchema = ({ inputSchema }: ToolDefinition) =>
  z.toJSONSchema(inputSchema, { target: "draft-7", io: "input" });
