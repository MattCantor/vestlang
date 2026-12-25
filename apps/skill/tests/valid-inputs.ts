import { TOOLS, type ToolPayload } from "@vestlang/tools";

export const MONTHLY_WITH_CLIFF = {
  dsl: "VEST OVER 48 months EVERY 1 month CLIFF 12 months",
  grant_date: "2025-01-01",
  grant_quantity: 4800,
};

/** What a tool answers when it is called without the runner. */
export function callDirectly(name: string, input: unknown): ToolPayload {
  const tool = TOOLS.find((t) => t.name === name);
  if (!tool) throw new Error(`no tool named ${name}`);
  return tool.handler(tool.inputSchema.parse(input));
}

const { dsl } = MONTHLY_WITH_CLIFF;

const { program } = callDirectly("vestlang_compile", { dsl }) as ToolPayload & {
  program: unknown;
};
const { artifact } = callDirectly("vestlang_persist", {
  ...MONTHLY_WITH_CLIFF,
  dsl: "VEST FROM EVENT ipo OVER 12 months EVERY 1 month",
}) as ToolPayload & { artifact: unknown };

/** One input per tool that the tool accepts and answers. */
export const VALID_INPUTS: Record<string, unknown> = {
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
  vestlang_evaluate: MONTHLY_WITH_CLIFF,
  // Its as_of defaults to today, which would make the answer change overnight.
  vestlang_evaluate_as_of: { ...MONTHLY_WITH_CLIFF, as_of: "2026-06-01" },
  vestlang_vested_between: {
    ...MONTHLY_WITH_CLIFF,
    from: "2026-01-01",
    to: "2026-12-31",
  },
  vestlang_verify_observations: {
    ...MONTHLY_WITH_CLIFF,
    observations: [{ kind: "balance", date: "2026-06-01", vested: 1700 }],
  },
  vestlang_lint: { dsl },
  vestlang_persist: MONTHLY_WITH_CLIFF,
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
