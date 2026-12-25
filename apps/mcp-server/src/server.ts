import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, resolve } from "node:path";
import { ToolError, TOOLS, type ToolDefinition } from "@vestlang/tools";
import { registerResources } from "./resources.js";

const INSTRUCTIONS = `Vestlang is a DSL for equity vesting schedules. This server
exposes the full vestlang pipeline (parse, compile, evaluate, verify, lint,
stringify) as tools, and publishes the grammar/spec/examples as resources.

Typical workflows:
- Natural language → vestlang: vestlang://docs/grammar is the authoring guide —
  the statement form and its clauses, anchors, selectors, conditions, worked
  translations, and the mistakes that fail validation. Fetch it first; it is
  authoritative for syntax and constraints. vestlang://examples/valid-statements
  is a small set of intent→syntax patterns; use it as a pattern reference, not
  the source of truth. Compose a statement, then always validate with
  vestlang_lint (and vestlang_parse for syntax) before showing it — on any
  diagnostic, fix and re-validate. When the description comes with a few known
  figures (a disclosed tranche, fiscal-year-end balances), fetch
  vestlang://docs/authoring and verify the draft against them.
- Narrative + a few known figures → verified vestlang: when the description is a
  loose narrative (a footnote tranche, year-end balances) rather than a full
  stream, fetch vestlang://docs/authoring for the propose→verify→refine recipe —
  it maps narrative phrases to observation kinds and walks the verify loop.
- Vestlang → plain English: call vestlang_compile to inspect the normalized
  AST, then explain it to the user.
- Scenario modeling: call vestlang_evaluate or vestlang_evaluate_as_of with
  a grant_date, grant_quantity, and any named events that the DSL references.
  Both treat the program as one grant — its statements collapse into a single
  schedule rather than being judged branch by branch. vestlang_evaluate returns
  the whole schedule with TWO verdicts: \`storable\` (what a record keeper could
  hold, computed without reading firings) and \`resolvesTo\` (what it works out to
  given the events you passed). They can differ — a gated start is a storable template that may
  resolve to impossible after an early firing. It also carries \`absenceAssumptions\`:
  events the resolves-to reading is assuming stayed absent (each
  { eventId, through, direction, inclusive, consequence, message } —
  direction-aware: the dangerous firing falls on the before/after side of
  \`through\`; \`consequence\` says how much it changes — grid-shift = a tranche
  moves, flips-to-impossible = the grant dies), whose later or backdated firing
  could change the
  answer — and a \`breakdown\`: each clause's own tranches and blockers (split into
  \`pendingBlockers\` and \`deadBlockers\`), for when you need to see which clause
  produced what.
- Checking a schedule against disclosed evidence: call
  vestlang_verify_observations with the DSL, the grant context, and dated
  observations — balance snapshots (vested/unvested share counts) and/or exact
  tranches (shares released on one date, e.g. a proxy footnote). It grades every
  supplied figure as a percent-of-grant gap against the schedule's own prediction
  and reports \`matches\` plus per-figure checks; it targets sparse evidence, where
  vestlang_infer_schedule (full stream in, exact DSL out) doesn't fit.
- Tranche array → vestlang: call vestlang_infer_schedule on an array of
  {date, amount} pairs to get the best-fit DSL. Candidate templates are derived
  analytically from the stream's date lattice and cumulative sums, each verified by
  evaluating it back through the real engine; the first that reproduces the stream
  in a fixed preference order wins. A stream no single schedule can read may still
  come back as a compact PLUS cover of concurrent layers, and anything still
  unrecognized falls back to a literal per-date list; diagnostics.recoveryMode says
  which happened. The result also carries a \`context\` object keyed as
  vestlang_evaluate's parameters (grant_date, grant_quantity, vesting_day_of_month,
  events); pass these directly to vestlang_evaluate alongside the returned DSL to
  re-evaluate it faithfully (the day-of-month is not encoded in the DSL). Note
  vestlang_infer_schedule assumes the tranches are the complete grant; for sparse
  partial evidence (a few footnote tranches, a year-end balance) use the authoring
  recipe (vestlang://docs/authoring) with vestlang_verify_observations instead.
- Persistence lifecycle: vestlang_persist compiles a DSL program ONCE into a
  storable artifact (canonical template + runtime + an out-of-band sidecar that
  maps each synthetic event to its definition). A program is storable only when it
  is lint-clean of error-severity diagnostics, valid, and resolves to a single
  \`template\`; anything else returns a clear error — a program the linter flags with
  an error (e.g. an unsatisfiable date window) is refused naming the diagnostic, an
  invalid program that over-allocates the grant is refused naming the
  over-allocation, and one whose shape isn't a single template is refused naming the
  status. A warning does not block storage. As the real-world events the schedule
  gates on actually fire, call vestlang_rehydrate
  with the stored artifact and the world's named-event firings — it returns the
  DELTA of synthetic events to now fire in the system of record (each with the
  date and the definition it resolved against), what's still pending, and the
  dated projection the record keeper will show once those firings are applied.

Dates are YYYY-MM-DD. Statements that reference named events (e.g.
EVENT "ipo") require those events to appear in the events map — otherwise the
schedule comes back pending: it carries blockers naming the unfired event, an empty or
partial projection, and (when the event was compared against a date) an entry in
absenceAssumptions. A comparison against an unfired event is pending, never silently
satisfied or impossible — the event could still be recorded later, even backdated.

Every tool result is tagged with a top-level \`ok\` boolean — one envelope across
all tools, success or refusal. On success: { ok: true, ...payload }. On a
structured refusal the tool still ran fine and its answer is the refusal:
{ ok: false, error: { ruleId, message, loc?, unresolved? } }. The \`ruleId\` is the
machine-readable failure code, present on every refusing tool ("syntax-error" for
malformed DSL, carrying \`loc\` — the source span; "evaluation-error"; tool-specific
codes such as "persist-not-storable", "rehydrate-missing-grant-date",
"offset-unresolved"). \`message\` is the human-readable explanation. Branch on
\`ok\` — a false \`ok\` is data to read, not a thrown error.

That envelope is separate from MCP's \`isError\` flag. \`isError: true\` marks a
genuine unstructured exception (a bad-input throw from vestlang_stringify or
vestlang_infer_schedule, a date-math overflow past the representable range, or an
input-schema rejection) — there is no \`ruleId\` to expose and no \`ok\` on the
result. A robust consumer checks \`isError\` first (protocol/exception failure),
then \`ok\` (structured refusal vs. success).

Note \`ok\` is the envelope flag, distinct from any domain field inside a success:
vestlang_evaluate's \`valid\` (false ⇔ the schedule over-allocates the grant) and
vestlang_lint's \`errorFree\` (false ⇔ there are error-severity diagnostics) both
live inside an { ok: true, ... } result.`;

// The handshake has to carry a version, so it had better be the real one — it is
// what a user quotes back in a bug report. package.json sits at the package root,
// which this names identically from src/server.ts and from the bundled dist/, the
// same trick resources.ts uses for its markdown.
const { version } = JSON.parse(
  readFileSync(
    resolve(dirname(fileURLToPath(import.meta.url)), "../package.json"),
    "utf8",
  ),
) as { version: string };

/** Who this server says it is — in the handshake, and on the HTTP health probe. */
export const SERVER_INFO = { name: "vestlang-mcp-server", version };

// Presents one tool over MCP: the payload goes out as text and as structured
// content. A ToolError becomes an error result here; the SDK does the same with
// anything else a handler throws.
function registerTool(server: McpServer, tool: ToolDefinition): void {
  const { name, title, description, inputSchema, annotations } = tool;
  server.registerTool(
    name,
    { title, description, inputSchema: inputSchema.shape, annotations },
    async (input) => {
      try {
        const payload = tool.handler(input);
        return {
          content: [{ type: "text", text: JSON.stringify(payload, null, 2) }],
          structuredContent: { ...payload },
        };
      } catch (err: unknown) {
        if (!(err instanceof ToolError)) throw err;
        return {
          isError: true,
          content: [{ type: "text", text: err.message }],
        };
      }
    },
  );
}

export function createServer(): McpServer {
  const server = new McpServer(SERVER_INFO, { instructions: INSTRUCTIONS });

  registerResources(server);

  for (const tool of TOOLS) registerTool(server, tool);

  return server;
}
