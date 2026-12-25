import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { TOOLS, type ToolPayload } from "@vestlang/tools";
import { z } from "zod";
import { createServer } from "../src/server.js";

// The server adds nothing of its own to a tool: what a client sees listed is the
// table, and what a call returns is what the handler returned.

type Args = Record<string, unknown>;

type CallResult = {
  isError?: boolean;
  content: { type: string; text: string }[];
  structuredContent?: Record<string, unknown>;
};

const client = new Client({ name: "test-client", version: "0.0.0" });

beforeAll(async () => {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    createServer().connect(serverTransport),
    client.connect(clientTransport),
  ]);
});

afterAll(() => client.close());

const callOverMcp = (name: string, args: Args) =>
  client.callTool({ name, arguments: args }) as Promise<CallResult>;

/** The same call without MCP: validate with the entry's schema, run its handler. */
function callDirectly(name: string, args: Args): ToolPayload {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool named ${name}`);
  return tool.handler(tool.inputSchema.parse(args));
}

const dsl = "VEST OVER 48 months EVERY 1 month CLIFF 12 months";
const grant = { grant_date: "2025-01-01", grant_quantity: 4800 };

const { program } = callDirectly("vestlang_compile", { dsl }) as ToolPayload & {
  program: unknown;
};
const { artifact } = callDirectly("vestlang_persist", {
  dsl: "VEST FROM EVENT ipo OVER 12 months EVERY 1 month",
  ...grant,
}) as ToolPayload & { artifact: unknown };

const VALID_ARGS: Record<string, Args> = {
  vestlang_parse: { dsl },
  vestlang_compile: { dsl },
  vestlang_stringify: { ast: program },
  vestlang_infer_schedule: {
    tranches: [
      { date: "2025-02-01", amount: 100 },
      { date: "2025-03-01", amount: 100 },
      { date: "2025-04-01", amount: 100 },
    ],
    grant_date: "2025-01-01",
  },
  vestlang_evaluate: { dsl, ...grant },
  vestlang_evaluate_as_of: { dsl, ...grant, as_of: "2026-06-01" },
  vestlang_vested_between: {
    dsl,
    ...grant,
    from: "2026-01-01",
    to: "2026-12-31",
  },
  vestlang_verify_observations: {
    dsl,
    ...grant,
    observations: [{ kind: "balance", date: "2026-06-01", vested: 1700 }],
  },
  vestlang_lint: { dsl },
  vestlang_persist: { dsl, ...grant },
  vestlang_rehydrate: {
    artifact,
    grant_quantity: 4800,
    events: { ipo: "2025-06-01" },
  },
  vestlang_add_period: { date: "2025-01-31", length: 1, unit: "months" },
  vestlang_date_diff: { from: "2024-01-31", to: "2024-03-01", unit: "months" },
  vestlang_resolve_offset: {
    expr: "EVENT ipo + 6 months",
    grant_date: "2025-01-01",
    events: { ipo: "2025-06-01" },
  },
  vestlang_resolve_vesting_day: {
    date: "2026-02-10",
    rule: "LAST_DAY_OF_MONTH",
  },
};

describe("the listed tools", () => {
  it("are the table's entries, in the table's order", async () => {
    const { tools } = await client.listTools();
    expect(tools).toHaveLength(15);
    expect(
      tools.map(({ name, title, description, annotations }) => ({
        name,
        title,
        description,
        annotations,
      })),
    ).toEqual(
      TOOLS.map(({ name, title, description, annotations }) => ({
        name,
        title,
        description,
        annotations,
      })),
    );
  });

  it("advertise each entry's own input schema", async () => {
    const { tools } = await client.listTools();
    for (const [i, entry] of TOOLS.entries()) {
      expect(tools[i].inputSchema, entry.name).toEqual(
        z.toJSONSchema(z.object(entry.inputSchema.shape), {
          target: "draft-7",
          io: "input",
        }),
      );
    }
  });

  it("never claim to refuse an unknown argument", async () => {
    const { tools } = await client.listTools();
    for (const tool of tools) {
      expect(tool.inputSchema.additionalProperties, tool.name).not.toBe(false);
    }
  });
});

describe("calling a tool over MCP and calling its handler directly", () => {
  it.each(TOOLS.map((t) => t.name))(
    "%s gives the same answer",
    async (name) => {
      const args = VALID_ARGS[name];
      expect(args, `add a case for ${name}`).toBeDefined();

      const payload = callDirectly(name, args);
      const res = await callOverMcp(name, args);

      // A refusal would match too, but it wouldn't exercise the tool.
      expect(payload.ok).toBe(true);
      expect(res.isError).toBeFalsy();
      expect(res.structuredContent).toEqual(payload);
      expect(res.content).toEqual([
        { type: "text", text: JSON.stringify(payload, null, 2) },
      ]);
    },
  );

  it("both ignore an argument the tool doesn't know", async () => {
    const args = { dsl, colour: "blue" };
    const expected = callDirectly("vestlang_parse", { dsl });

    expect(callDirectly("vestlang_parse", args)).toEqual(expected);
    const res = await callOverMcp("vestlang_parse", args);
    expect(res.isError).toBeFalsy();
    expect(res.structuredContent).toEqual(expected);
  });
});

describe("a tool that can't use its input", () => {
  it("comes back as an MCP error carrying the tool's message", async () => {
    const res = await callOverMcp("vestlang_stringify", { ast: {} });
    expect(res.isError).toBe(true);
    expect(res.structuredContent).toBeUndefined();
    expect(res.content).toEqual([
      {
        type: "text",
        text:
          "Stringify failed: Cannot stringify AST: it is not a well-formed normalized vestlang program.\n" +
          '  - (root): expected a STATEMENT, got type "undefined". Pass a Statement or Program from vestlang_compile.',
      },
    ]);
  });
});
