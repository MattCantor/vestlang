/**
 * Thrown by a tool handler when it can't use the input it was given and has no
 * structured refusal to return. The message is written for the caller, so a
 * surface can show it as is. Any other throw is an unexpected failure.
 */
export class ToolError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ToolError";
  }
}
