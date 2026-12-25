// @vestlang/tools — the vestlang tools, defined once. A surface that offers them
// reads this table instead of describing the tools itself, so every surface
// validates the same input and gives the same answer.

export { TOOLS } from "./table.js";
export type { ToolDefinition, ToolPayload, ToolAnnotations } from "./tool.js";
export { ToolError } from "./tool-error.js";
