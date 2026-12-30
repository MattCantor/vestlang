import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { describe, expect, it } from "vitest";
import { MAX_EVENTS } from "@vestlang/evaluator";
import { MAX_INSTALLMENTS } from "@vestlang/vesting-math";
import { createServer } from "../src/server.js";

// Tool descriptions are the behavioral contract LLM clients act on, so a stale one
// is a real defect. This guards the `vestlang_evaluate` description against the #242
// regression: it claimed the `unrepresentable` storable verdict had "today only
// an event-anchored cliff" when the code (types/evaluation.ts StorableVerdict,
// evaluator/resolve/storable.ts) has three causes.

async function connectedClient(): Promise<Client> {
  const server = createServer();
  const client = new Client({ name: "test-client", version: "0.0.0" });
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  await Promise.all([
    server.connect(serverTransport),
    client.connect(clientTransport),
  ]);
  return client;
}

async function descriptionOf(toolName: string): Promise<string> {
  const client = await connectedClient();
  const { tools } = await client.listTools();
  const tool = tools.find((t) => t.name === toolName);
  expect(tool, `tool ${toolName} should be registered`).toBeDefined();
  return tool!.description ?? "";
}

describe("mcp-server / vestlang_evaluate description (#242)", () => {
  it("does not understate the 'unrepresentable' verdict", async () => {
    const description = await descriptionOf("vestlang_evaluate");
    // The stale claim — and any "today only … cliff" understatement of it.
    expect(description).not.toContain("today only an event-anchored cliff");
    expect(description).not.toMatch(/today only.*cliff/i);
  });

  it("names the remaining causes of an 'unrepresentable' verdict and notes event cliffs are excluded", async () => {
    const description = await descriptionOf("vestlang_evaluate");
    // Under #255 the EVENT_CLIFF cause is gone (an event-held cliff stores as a
    // template via event_condition); the remaining causes are DEFERRED_CLIFF and
    // EVENT_CHAINED_TAIL, described in prose mirroring the StorableVerdict doc.
    expect(description).toContain("until an event fires");
    expect(description).toContain("chained behind a start");
    // It must say an event-held cliff is NOT unrepresentable (it's a template).
    expect(description).toMatch(/event[- ]held cliff is NOT/i);
    expect(description).toContain("event_condition");
  });

  it("documents the recovered block surfaced on a rescue", async () => {
    const description = await descriptionOf("vestlang_evaluate");
    expect(description).toContain("`recovered`");
  });

  it("names the two verdicts by their wire keys", async () => {
    const description = await descriptionOf("vestlang_evaluate");
    // The verdict keys the payload actually carries — the description must match
    // them so a client reads the right fields off the result.
    expect(description).toContain("`storable`");
    expect(description).toContain("`resolvesTo`");
  });
});

describe("mcp-server / absenceAssumptions consequence in descriptions (#448)", () => {
  it("the evaluate and resolve_offset descriptions enumerate `consequence`", async () => {
    for (const tool of ["vestlang_evaluate", "vestlang_resolve_offset"]) {
      const description = await descriptionOf(tool);
      // The absence record now carries the grid-shift vs flips-to-impossible tag;
      // a client reading the description must see it listed alongside the other
      // fields.
      expect(description, tool).toContain("consequence");
    }
  });
});

describe("mcp-server / vestlang_evaluate_as_of description (#379)", () => {
  it("no longer advertises a cliff field in the summary roll-up", async () => {
    // The vestigial cliff-date summary field was removed, so the tool description
    // must not promise a cliff in its roll-up.
    const description = await descriptionOf("vestlang_evaluate_as_of");
    expect(description).not.toContain("cliff");
  });
});

describe("mcp-server / vestlang_evaluate_as_of validity channel in description", () => {
  it("documents the `valid` / `findings` validity channel", async () => {
    // The as-of read used to "carry no verdict"; it now reports the same
    // over-allocation verdict evaluate does, so the description must say so.
    const description = await descriptionOf("vestlang_evaluate_as_of");
    expect(description).toContain("`valid`");
    expect(description).toContain("`findings`");
    expect(description).toMatch(/allocates more than the grant/i);
    // The over-allocation example uses the 0.6 + 0.6 shape, not a cliff one — the
    // word "cliff" must still be absent (guarded above and re-asserted here).
    expect(description).not.toContain("cliff");
  });
});

describe("mcp-server / compile-does-not-certify-allocatability nudge (#431)", () => {
  it("vestlang_compile says it is the parse tool, not an allocatability oracle", async () => {
    const description = await descriptionOf("vestlang_compile");
    // It is the DSL → AST parse tool; producing the AST does not certify the
    // schedule fits the grant.
    expect(description).toMatch(/parse tool/i);
    expect(description).toMatch(/not an allocatability oracle/i);
    expect(description).toMatch(/does not certify/i);
  });

  it("the schedule-producing tools route the over-allocation answer to valid/findings", async () => {
    for (const tool of [
      "vestlang_evaluate",
      "vestlang_evaluate_as_of",
      "vestlang_vested_between",
    ]) {
      const description = await descriptionOf(tool);
      // The nudge: compiling/evaluating does not by itself certify the schedule
      // fits the grant — that answer is the valid/findings channel.
      expect(description, tool).toMatch(/does not by itself certify/i);
      expect(description, tool).toContain("`valid`");
      expect(description, tool).toContain("`findings`");
    }
  });
});

describe("mcp-server / vestlang_infer_schedule description states the input cap", () => {
  it("names the maximum tranche-entry count", async () => {
    // The tool description is the input contract LLM clients read; it must state
    // the maximum entry count, sourced from the shared installment cap.
    const description = await descriptionOf("vestlang_infer_schedule");
    expect(description).toContain(String(MAX_INSTALLMENTS));
  });
});

describe("mcp-server / vestlang_infer_schedule context passthrough", () => {
  // The day-of-month isn't encoded in the emitted DSL, so the tool hands back a
  // context keyed as vestlang_evaluate's parameters. The description must instruct
  // consumers to forward it — and the old "IMPORTANT … vesting_day_of_month" footgun
  // caveat (which merely documented the divergence) must be gone.
  it("the tool description tells consumers to forward the context to vestlang_evaluate", async () => {
    const description = await descriptionOf("vestlang_infer_schedule");
    expect(description).toContain("pass these directly to vestlang_evaluate");
    expect(description).not.toMatch(/IMPORTANT[\s\S]*vesting_day_of_month/i);
  });

  it("the server instructions tell consumers to forward the context too", async () => {
    const client = await connectedClient();
    const instructions = client.getInstructions() ?? "";
    expect(instructions).toContain("pass these directly to vestlang_evaluate");
    expect(instructions).not.toContain("diagnostics.vestingDayOfMonth");
  });
});

describe("mcp-server / vestlang_evaluate description states the events cap", () => {
  it("names the maximum events-map entry count", async () => {
    // A distinguishing phrase, not a bare number: "1000" is a substring of the
    // installment cap (10000), so match the count paired with "events".
    const description = await descriptionOf("vestlang_evaluate");
    expect(description).toMatch(new RegExp(`${MAX_EVENTS}\\s*events`, "i"));
  });
});

describe("mcp-server / server INSTRUCTIONS error-shape paragraph (#296, AC#8)", () => {
  it("no longer enumerates only the two syntax/evaluation ruleIds", async () => {
    const client = await connectedClient();
    const instructions = client.getInstructions() ?? "";
    // It still describes the structured { error: { ruleId, message } } shape and
    // names syntax-error...
    expect(instructions).toMatch(/ruleId/);
    expect(instructions).toContain("syntax-error");
    // ...but it's no longer pinned to exactly those two: the pre-#296 text read
    // ` or "evaluation-error" for`, framing the two as the whole list. Now other
    // tool-specific ruleIds (e.g. offset-*) flow through the same shape.
    expect(instructions).not.toMatch(/or "evaluation-error" for/);
  });
});

describe("mcp-server / server INSTRUCTIONS unified envelope (#345, AC#7)", () => {
  it("names the `ok` success/refusal discriminant", async () => {
    const client = await connectedClient();
    const instructions = client.getInstructions() ?? "";
    // The two arms of the envelope are spelled out, keyed on `ok`.
    expect(instructions).toContain("ok: true");
    expect(instructions).toContain("ok: false");
  });

  it("references the `isError` exception boundary as distinct from `ok`", async () => {
    const client = await connectedClient();
    const instructions = client.getInstructions() ?? "";
    // The two-tier model: isError is the exception channel, separate from the
    // structured-refusal envelope.
    expect(instructions).toContain("isError");
    expect(instructions).toMatch(/isError[\s\S]*exception/i);
  });
});

describe("mcp-server / authoring recipe routing in INSTRUCTIONS", () => {
  // Each workflow entry begins on its own `- ` bullet. Split on that anchor so the
  // pointers can be checked in the RIGHT entry — a flat occurrence count would pass
  // with both mentions crammed into one bullet, but placement is the requirement.
  function bulletEntries(instructions: string): string[] {
    return instructions.split(/\n- /).slice(1);
  }

  it("gives the narrative-plus-figures workflow its own entry pointing at the recipe", async () => {
    const client = await connectedClient();
    const entries = bulletEntries(client.getInstructions() ?? "");
    const authoring = entries.find((e) =>
      e.startsWith("Narrative + a few known figures"),
    );
    expect(authoring, "no narrative-plus-figures workflow entry").toBeDefined();
    expect(authoring).toContain("vestlang://docs/authoring");
  });

  it("routes the natural-language entry to the recipe when figures accompany the description", async () => {
    const client = await connectedClient();
    const entries = bulletEntries(client.getInstructions() ?? "");
    const nl = entries.find((e) => e.startsWith("Natural language → vestlang"));
    expect(nl, "no natural-language workflow entry").toBeDefined();
    expect(nl).toContain("vestlang://docs/authoring");
  });

  it("caveats the tranche-array entry with infer_schedule's completeness assumption", async () => {
    const client = await connectedClient();
    const entries = bulletEntries(client.getInstructions() ?? "");
    const tranche = entries.find((e) =>
      e.startsWith("Tranche array → vestlang"),
    );
    expect(tranche, "no tranche-array workflow entry").toBeDefined();
    expect(tranche).toContain("assumes the tranches are the complete grant");
  });
});

describe("mcp-server / authoring recipe pointers in tool descriptions", () => {
  it("verify_observations points at the recipe and flags weak evidence on a bare match", async () => {
    const description = await descriptionOf("vestlang_verify_observations");
    expect(description).toContain("vestlang://docs/authoring");
    expect(description).toContain("weak evidence");
  });

  it("infer_schedule states the complete-grant assumption and routes sparse cases to the recipe", async () => {
    const description = await descriptionOf("vestlang_infer_schedule");
    expect(description).toContain(
      "assumes the tranches are the complete grant",
    );
    expect(description).toContain("vestlang://docs/authoring");
  });
});

describe("mcp-server / vestlang_infer_schedule grant_quantity guard in description", () => {
  it("names the optional grant_quantity, its diagnostic-only nature, and diagnostics.coverage — without dropping the sparse-stream warning", async () => {
    const description = await descriptionOf("vestlang_infer_schedule");
    // The new guard: the optional input, the promise it never changes inference or
    // refuses, and the field it surfaces.
    expect(description).toContain("grant_quantity");
    expect(description).toContain("diagnostics.coverage");
    expect(description).toMatch(/never refuses/i);
    // The pre-existing sparse-stream warning is EXTENDED, not replaced — its three
    // pinned substrings must survive alongside the guard.
    expect(description).toContain(
      "assumes the tranches are the complete grant",
    );
    expect(description).toContain("vestlang://docs/authoring");
    expect(description).toContain("pass these directly to vestlang_evaluate");
  });
});
