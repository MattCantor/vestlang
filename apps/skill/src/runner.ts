import {
  ToolError,
  TOOLS,
  type ToolDefinition,
  type ToolPayload,
} from "@vestlang/tools";
import { z } from "zod";

export interface RunnerDeps {
  readStdin: () => Promise<string>;
  readFile: (path: string) => Promise<string>;
  build: { version: string; commit: string };
  tools?: readonly ToolDefinition[];
}

export interface RunResult {
  /** 0: the tool answered. 2: the call or its input was refused. 1: anything else. */
  exitCode: 0 | 1 | 2;
  stdout: string;
  stderr: string;
}

type Command =
  | { kind: "list" }
  | { kind: "version" }
  | { kind: "describe"; toolName: string }
  | { kind: "run-from-stdin"; toolName: string }
  | { kind: "run-from-file"; toolName: string; path: string }
  | { kind: "usage-error"; message: string };

const USAGE =
  "usage: vestlang.mjs <tool_name> [input.json] | --list | --describe <tool_name> | --version";

function parseCommand(argv: readonly string[]): Command {
  const usageError = (problem: string): Command => ({
    kind: "usage-error",
    message: `${problem}; ${USAGE}`,
  });

  const [first, second, ...surplus] = argv;
  if (first === undefined) return usageError("no tool name given");

  const strayFlag = argv.slice(1).find((arg) => arg.startsWith("-"));
  if (strayFlag !== undefined) {
    return usageError(`unexpected flag ${strayFlag}`);
  }
  if (surplus.length > 0) {
    return usageError(`unexpected argument ${surplus[0]}`);
  }

  if (first === "--list" || first === "--version") {
    if (second !== undefined) {
      return usageError(`${first} takes no argument`);
    }
    return { kind: first === "--list" ? "list" : "version" };
  }
  if (first === "--describe") {
    return second === undefined
      ? usageError("--describe needs a tool name")
      : { kind: "describe", toolName: second };
  }
  if (first.startsWith("-")) return usageError(`unknown flag ${first}`);

  return second === undefined
    ? { kind: "run-from-stdin", toolName: first }
    : { kind: "run-from-file", toolName: first, path: second };
}

const toJson = (value: unknown) => `${JSON.stringify(value, null, 2)}\n`;

const messageOf = (err: unknown) =>
  err instanceof Error ? err.message : String(err);

const answer = (value: unknown): RunResult => ({
  exitCode: 0,
  stdout: toJson(value),
  stderr: "",
});

const refuse = (
  error: string,
  details: { index?: number; issues?: unknown[] } = {},
): RunResult => ({
  exitCode: 2,
  stdout: "",
  stderr: toJson({ error, ...details }),
});

export const crash = (context: string, err: unknown): RunResult => ({
  exitCode: 1,
  stdout: "",
  stderr: `${context}: ${messageOf(err)}`.replace(/\s+/g, " ").trim() + "\n",
});

/**
 * Runs a tool over the input text: once for an object, once per element for an
 * array. An array either succeeds whole or prints no results at all, so a caller
 * never has to work out which part of the output to trust.
 */
function runTool(tool: ToolDefinition, source: string): RunResult {
  let input: unknown;
  try {
    input = JSON.parse(source);
  } catch (err) {
    return refuse(`input is not valid JSON: ${messageOf(err)}`);
  }

  const isBatch = Array.isArray(input);
  const elements: unknown[] = isBatch ? (input as unknown[]) : [input];
  const position = (index: number) => (isBatch ? { index } : {});

  // Everything is validated before anything runs, so one failure reports every
  // bad element. The schema also turns away elements that aren't objects.
  const parsed: Parameters<ToolDefinition["handler"]>[0][] = [];
  const issues: unknown[] = [];
  for (const [index, element] of elements.entries()) {
    const result = tool.inputSchema.safeParse(element);
    if (result.success) {
      parsed.push(result.data);
    } else {
      for (const issue of result.error.issues) {
        issues.push({ ...position(index), ...issue });
      }
    }
  }
  if (issues.length > 0) {
    return refuse(`input does not match the schema of ${tool.name}`, {
      issues,
    });
  }

  const payloads: ToolPayload[] = [];
  for (const [index, args] of parsed.entries()) {
    try {
      payloads.push(tool.handler(args));
    } catch (err) {
      if (err instanceof ToolError) return refuse(err.message, position(index));
      return crash(
        isBatch
          ? `${tool.name} failed at index ${index}`
          : `${tool.name} failed`,
        err,
      );
    }
  }
  return answer(isBatch ? payloads : payloads[0]);
}

/** Never rejects: whatever goes wrong comes back as a result. */
export async function run(
  argv: readonly string[],
  deps: RunnerDeps,
): Promise<RunResult> {
  try {
    return await execute(argv, deps);
  } catch (err) {
    return crash("unexpected failure", err);
  }
}

async function execute(
  argv: readonly string[],
  { readStdin, readFile, build, tools = TOOLS }: RunnerDeps,
): Promise<RunResult> {
  const command = parseCommand(argv);
  switch (command.kind) {
    case "usage-error":
      return refuse(command.message);
    case "list":
      return answer(tools.map((tool) => tool.name));
    case "version":
      return answer({ version: build.version, commit: build.commit });
    case "describe":
    case "run-from-stdin":
    case "run-from-file":
      break;
  }

  // Looked up before any input is read: a misspelt name should fail at once, not
  // wait on stdin first.
  const tool = tools.find(({ name }) => name === command.toolName);
  if (!tool) {
    return refuse(
      `unknown tool ${command.toolName}; --list prints the tool names`,
    );
  }

  if (command.kind === "describe") {
    const { name, title, description } = tool;
    const inputSchema = z.toJSONSchema(tool.inputSchema, {
      target: "draft-7",
      io: "input",
    });
    return answer({ name, title, description, inputSchema });
  }

  let source: string;
  try {
    source = await (command.kind === "run-from-file"
      ? readFile(command.path)
      : readStdin());
  } catch (err) {
    return refuse(`cannot read input: ${messageOf(err)}`);
  }
  return runTool(tool, source);
}
