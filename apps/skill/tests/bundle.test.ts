import { execFileSync, spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, openSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { ToolError, TOOLS } from "@vestlang/tools";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import mcpServerManifest from "../../mcp-server/package.json" with { type: "json" };
import { createSandbox, type Sandbox } from "./bundle.js";
import {
  callDirectly,
  MONTHLY_WITH_CLIFF,
  VALID_INPUTS,
} from "./valid-inputs.js";

let sandbox: Sandbox;

beforeAll(async () => {
  sandbox = await createSandbox();
});
afterAll(() => sandbox.remove());

const TOO_FAR = { date: "2025-01-01", length: 300_000_000, unit: "days" };
const NOT_AN_AST = { ast: {} };

function toolErrorMessage(name: string, input: unknown): string {
  try {
    callDirectly(name, input);
  } catch (err) {
    if (err instanceof ToolError) return err.message;
    throw err;
  }
  throw new Error(`${name} accepted the input`);
}

describe("the bundle alone in a directory", () => {
  it("evaluates a schedule", async () => {
    const { exitCode, stdout, stderr } = await sandbox.run(
      ["vestlang_evaluate"],
      { input: MONTHLY_WITH_CLIFF },
    );
    expect(stderr).toBe("");
    expect(exitCode).toBe(0);

    const { installments } = JSON.parse(stdout);
    expect(installments).toHaveLength(37);
    expect(installments[0]).toMatchObject({ date: "2026-01-01", amount: 1200 });
    expect(installments.at(-1)).toMatchObject({
      date: "2029-01-01",
      amount: 100,
    });
  });

  it.each(TOOLS.map((tool) => tool.name))(
    "%s answers what its handler answers",
    async (name) => {
      const input = VALID_INPUTS[name];
      expect(input, `add an input for ${name}`).toBeDefined();

      const expected = callDirectly(name, input);
      // A refusal would match too, but it wouldn't exercise the tool.
      expect(expected.ok).toBe(true);

      const { exitCode, stdout } = await sandbox.run([name], { input });
      expect(exitCode).toBe(0);
      expect(JSON.parse(stdout)).toEqual(expected);
    },
  );

  it("gives the same dates in every timezone", async () => {
    const [west, east] = await Promise.all(
      ["America/Los_Angeles", "Pacific/Kiritimati"].map((TZ) =>
        sandbox.run(["vestlang_evaluate"], {
          input: MONTHLY_WITH_CLIFF,
          env: { TZ },
        }),
      ),
    );
    expect(west.exitCode).toBe(0);
    expect(west.stdout).toBe(east.stdout);

    const { installments } = JSON.parse(west.stdout);
    expect(installments[0].date).toBe("2026-01-01");
    expect(installments.at(-1).date).toBe("2029-01-01");
  });

  it("answers a DSL syntax error with the tool's refusal", async () => {
    const { exitCode, stdout } = await sandbox.run(["vestlang_parse"], {
      input: { dsl: "VEST OVER banana" },
    });
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toMatchObject({
      ok: false,
      error: { ruleId: "syntax-error" },
    });
  });
});

describe("a refused call", () => {
  async function refusal(args: string[], input?: unknown) {
    const { exitCode, stdout, stderr } = await sandbox.run(args, { input });
    expect(exitCode).toBe(2);
    expect(stdout).toBe("");
    const report = JSON.parse(stderr);
    expect(report.error).toBeTypeOf("string");
    return report;
  }

  // No input is given to these, so stdin is open the whole time: they also show
  // that a bad call is turned away without waiting for any.
  it.each<[cause: string, args: string[]]>([
    ["no tool name", []],
    ["an unknown flag", ["--frobnicate"]],
    ["a flag after the tool name", ["vestlang_parse", "--pretty"]],
    ["a surplus argument", ["vestlang_parse", "a.json", "b.json"]],
    ["a surplus argument to --list", ["--list", "vestlang_parse"]],
    ["--describe with no tool", ["--describe"]],
    ["--describe of an unknown tool", ["--describe", "vestlang_nope"]],
    ["an unknown tool", ["vestlang_nope"]],
    ["a missing input file", ["vestlang_parse", "missing.json"]],
  ])("reports %s", async (_cause, args) => {
    await refusal(args);
  });

  it.each<[cause: string, input: unknown]>([
    ["malformed JSON", "{ dsl: "],
    ["empty input", ""],
    ["a scalar", 42],
    ["an array holding a non-object", [1]],
  ])("reports %s", async (_cause, input) => {
    await refusal(["vestlang_parse"], input);
  });

  it("passes on what the schema said was wrong", async () => {
    const input = { ...MONTHLY_WITH_CLIFF, grant_quantity: "lots" };
    const { issues } = await refusal(["vestlang_evaluate"], input);
    expect(issues).toHaveLength(1);
    expect(issues[0].path).toEqual(["grant_quantity"]);

    // Word for word what zod says when it isn't bundled.
    const evaluate = TOOLS.find((tool) => tool.name === "vestlang_evaluate");
    expect(issues).toEqual(
      evaluate?.inputSchema.safeParse(input).error?.issues,
    );
  });

  it("reports every problem in a very large input", async () => {
    const tranches = Array<number>(150_000).fill(1);
    const { issues } = await refusal(["vestlang_infer_schedule"], { tranches });
    // Plus one for the length of the array, which is over the tool's limit.
    expect(issues).toHaveLength(tranches.length + 1);
  });

  it("passes on the message of a tool that can't use its input", async () => {
    const report = await refusal(["vestlang_stringify"], NOT_AN_AST);
    expect(report).toEqual({
      error: toolErrorMessage("vestlang_stringify", NOT_AN_AST),
    });
  });
});

describe("a tool that fails unexpectedly", () => {
  it("gets one line on stderr and no stack trace", async () => {
    const { exitCode, stdout, stderr } = await sandbox.run(
      ["vestlang_add_period"],
      { input: TOO_FAR },
    );
    expect(exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^[^\n]*out of representable range[^\n]*\n$/);
    expect(stderr).not.toMatch(/\bat .*:\d+/);
  });
});

describe("output that can't be written", () => {
  // A process still going at the timeout is killed, and its exit code is null.
  function start(
    args: string[],
    stdout: "pipe" | number,
    stderrTo: "pipe" | number = "pipe",
  ) {
    const child = spawn(process.execPath, ["vestlang.mjs", ...args], {
      cwd: sandbox.dir,
      stdio: ["ignore", stdout, stderrTo],
      timeout: 10_000,
      killSignal: "SIGKILL",
    });
    let stderr = "";
    child.stderr?.on("data", (chunk) => (stderr += chunk));
    const finished = once(child, "close").then(([exitCode]) => ({
      exitCode,
      stderr,
    }));
    return { child, finished };
  }

  it("is no failure when the reader has seen enough", async () => {
    // Prints several megabytes, far more than a pipe holds, so the bundle is
    // still writing when the reader leaves.
    const depth = 500;
    const dsl = `VEST FROM ${"EARLIER OF (DATE 2025-01-01, ".repeat(depth)}DATE 2025-01-02${")".repeat(depth)}`;
    await writeFile(join(sandbox.dir, "deep.json"), JSON.stringify({ dsl }));

    const { child, finished } = start(["vestlang_parse", "deep.json"], "pipe");
    child.stdout?.once("data", () => child.stdout?.destroy());
    expect(await finished).toEqual({ exitCode: 0, stderr: "" });
  });

  it("keeps its exit code when nobody reads the whole report", async () => {
    await writeFile(
      join(sandbox.dir, "invalid.json"),
      JSON.stringify({ tranches: Array(150_000).fill(1) }),
    );
    const { child, finished } = start(
      ["vestlang_infer_schedule", "invalid.json"],
      "pipe",
    );
    child.stderr?.once("data", () => child.stderr?.destroy());
    expect((await finished).exitCode).toBe(2);
  });

  it.skipIf(!existsSync("/dev/full"))(
    "ends the process when neither stream can be written",
    async () => {
      const full = openSync("/dev/full", "w");
      const refused = start(["--nope"], full, full);
      const answered = start(["--list"], full, full);
      expect((await refused.finished).exitCode).toBe(2);
      expect((await answered.finished).exitCode).toBe(1);
    },
  );

  it.skipIf(!existsSync("/dev/full"))(
    "is reported on one line when the disk is full",
    async () => {
      const { finished } = start(["--list"], openSync("/dev/full", "w"));
      const { exitCode, stderr } = await finished;
      expect(exitCode).toBe(1);
      expect(stderr).toMatch(/^[^\n]*ENOSPC[^\n]*\n$/);
    },
  );
});

describe("an array of inputs", () => {
  it("gets an array of answers in the same order", async () => {
    const batch = ["2025-01-31", "2024-01-31", "2025-06-15"].map((date) => ({
      date,
      length: 1,
      unit: "months",
    }));
    const { exitCode, stdout } = await sandbox.run(["vestlang_add_period"], {
      input: batch,
    });
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual([
      { ok: true, date: "2025-02-28" },
      { ok: true, date: "2024-02-29" },
      { ok: true, date: "2025-07-15" },
    ]);
  });

  it("may be empty", async () => {
    const { exitCode, stdout } = await sandbox.run(["vestlang_parse"], {
      input: [],
    });
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual([]);
  });

  it("is refused whole, naming every element that fails the schema", async () => {
    const valid = { dsl: "VEST" };
    const { exitCode, stdout, stderr } = await sandbox.run(["vestlang_parse"], {
      input: [{}, valid, { dsl: 7 }, valid],
    });
    expect(exitCode).toBe(2);
    expect(stdout).toBe("");
    const { issues } = JSON.parse(stderr) as { issues: { index: number }[] };
    expect(new Set(issues.map((issue) => issue.index))).toEqual(
      new Set([0, 2]),
    );
  });

  it("is refused whole when the tool can't use one element", async () => {
    const { exitCode, stdout, stderr } = await sandbox.run(
      ["vestlang_stringify"],
      { input: [VALID_INPUTS.vestlang_stringify, NOT_AN_AST] },
    );
    expect(exitCode).toBe(2);
    expect(stdout).toBe("");
    expect(JSON.parse(stderr)).toEqual({
      error: toolErrorMessage("vestlang_stringify", NOT_AN_AST),
      index: 1,
    });
  });

  it("fails whole when the tool breaks on one element", async () => {
    const { exitCode, stdout, stderr } = await sandbox.run(
      ["vestlang_add_period"],
      { input: [VALID_INPUTS.vestlang_add_period, TOO_FAR] },
    );
    expect(exitCode).toBe(1);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^[^\n]*at index 1:[^\n]*\n$/);
  });
});

describe("where input comes from", () => {
  it("makes no difference to the answer", async () => {
    await writeFile(
      join(sandbox.dir, "input.json"),
      JSON.stringify(MONTHLY_WITH_CLIFF),
    );
    // stdin is left open for the file run, which must not wait on it.
    const [fromFile, fromStdin] = await Promise.all([
      sandbox.run(["vestlang_evaluate", "input.json"]),
      sandbox.run(["vestlang_evaluate"], { input: MONTHLY_WITH_CLIFF }),
    ]);
    expect(fromFile.exitCode).toBe(0);
    expect(fromFile).toEqual(fromStdin);
  });
});

// stdin stays open throughout, so each of these would time out if it read any.
describe("discovery", () => {
  it("lists the tools in the table's order", async () => {
    const { exitCode, stdout } = await sandbox.run(["--list"]);
    expect(exitCode).toBe(0);
    const names = JSON.parse(stdout);
    expect(names).toHaveLength(15);
    expect(names).toEqual(TOOLS.map((tool) => tool.name));
  });

  it("describes each tool, input schema included", async () => {
    await Promise.all(
      TOOLS.map(async ({ name, title, description, inputSchema }) => {
        const { exitCode, stdout } = await sandbox.run(["--describe", name]);
        expect(exitCode).toBe(0);
        expect(JSON.parse(stdout)).toEqual({
          name,
          title,
          description,
          inputSchema: z.toJSONSchema(inputSchema, {
            target: "draft-7",
            io: "input",
          }),
        });
      }),
    );
  });

  it("reports the MCP server's version and the commit it was built from", async () => {
    const { exitCode, stdout } = await sandbox.run(["--version"]);
    expect(exitCode).toBe(0);
    expect(JSON.parse(stdout)).toEqual({
      version: mcpServerManifest.version,
      commit: execFileSync("git", ["rev-parse", "--short", "HEAD"], {
        cwd: import.meta.dirname,
        encoding: "utf8",
      }).trim(),
    });
  });
});
