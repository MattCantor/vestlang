import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { evaluateProgram } from "@vestlang/evaluator";
import { normalizeProgram, parse } from "@vestlang/vestlang";
import {
  INDETERMINATE_SENTINEL,
  VESTLANG_AUTHORING_PROMPT,
  VESTLANG_GRAMMAR_GUIDE,
} from "@vestlang/vestlang/authoring";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");
const PROMPT_SOURCE = readFileSync(
  join(repoRoot, "packages/vestlang/src/authoring/prompt.ts"),
  "utf8",
);

// The guide is published as an MCP resource, so its body lands in a chat host's
// context. Anything written for a program answering one API call becomes an
// instruction that host will follow — and a user asking about their vesting gets
// back a bare DSL string, or a sentinel word.
describe("the grammar guide", () => {
  // Each rule is checked in both directions. An assertion that only said the
  // guide lacks the text would go quietly vacuous the first time someone
  // rewords it in prompt.ts; requiring the prompt to still carry it means a
  // reword fails here instead.
  it.each([
    "Reply with vestlang source and nothing else",
    "wrapped in prose or a code fence",
  ])("keeps the reply-format rule %j out of the guide", (rule) => {
    expect(VESTLANG_AUTHORING_PROMPT).toContain(rule);
    expect(VESTLANG_GRAMMAR_GUIDE).not.toContain(rule);
  });

  it("carries no sentinel, including in the worked translation that taught it", () => {
    expect(VESTLANG_GRAMMAR_GUIDE).not.toContain(INDETERMINATE_SENTINEL);
    // The prompt still teaches the don't-guess rule by example; the guide has to
    // keep teaching it, in its own words.
    expect(VESTLANG_GRAMMAR_GUIDE).toContain(
      "Vests as set forth in the participant's award agreement.",
    );
  });
});

// Two near-identical 7 KB literals would reintroduce exactly the duplication the
// guide exists to remove. What keeps them honest is that they are one template:
// the shared sentences below appear once in the source, and both constants get
// them from there.
describe("the prompt and the guide", () => {
  const SHARED = [
    "OVER is the total span, EVERY the cadence.",
    "Offsets stack, and mixed units always apply months first",
    "vestingStart cannot anchor a FROM (it would define itself)",
    "# Mistakes that fail validation",
    // These two open a bullet and a worked translation whose endings differ per
    // audience, which is exactly where a near-duplicate literal would creep back.
    "A description pins nothing down when it names no cadence",
    '"Vests as set forth in the participant\'s award agreement."',
  ];

  it.each(SHARED)("writes %j once and hands it to both", (sentence) => {
    expect(PROMPT_SOURCE.split(sentence).length - 1).toBe(1);
    expect(VESTLANG_AUTHORING_PROMPT).toContain(sentence);
    expect(VESTLANG_GRAMMAR_GUIDE).toContain(sentence);
  });

  it("emit a byte-identical grammar section", () => {
    const section = (text: string) =>
      text.slice(
        text.indexOf("# The statement"),
        text.indexOf("# Worked translations"),
      );
    expect(section(VESTLANG_GRAMMAR_GUIDE).length).toBeGreaterThan(4000);
    expect(section(VESTLANG_GRAMMAR_GUIDE)).toBe(
      section(VESTLANG_AUTHORING_PROMPT),
    );
  });
});

// The guide tells the reader which day each of these spellings vests on. The
// example check elsewhere only proves they parse and lint, so the days are
// pinned here.
describe("a dated vest with a condition, against an event with a deadline", () => {
  const DATED = "VEST FROM DATE 2027-10-01 CLIFF EVENT tsrGoal";
  const DATED_WITH_LIMIT = `${DATED} BEFORE DATE 2027-10-01`;
  const EVENT_LED = "VEST FROM EVENT tsrGoal BEFORE DATE 2027-10-01";

  const outcome = (dsl: string, tsrGoal?: string) => {
    const { installments } = evaluateProgram(normalizeProgram(parse(dsl)), {
      grantDate: "2025-01-01",
      grantQuantity: 300,
      events: { tsrGoal },
    }).resolvesTo;
    return installments.map((i) => (i.state === "RESOLVED" ? i.date : i.state));
  };

  it.each([DATED, DATED_WITH_LIMIT, EVENT_LED])(
    "is in the guide: %s",
    (dsl) => {
      expect(VESTLANG_GRAMMAR_GUIDE).toContain(`\`\`\`vest\n${dsl}\n\`\`\``);
    },
  );

  it.each([
    [DATED, undefined, "UNRESOLVED"],
    [DATED, "2027-03-15", "2027-10-01"],
    [DATED, "2027-10-01", "2027-10-01"],
    [DATED, "2028-02-10", "2028-02-10"],
    [DATED_WITH_LIMIT, undefined, "UNRESOLVED"],
    [DATED_WITH_LIMIT, "2027-03-15", "2027-10-01"],
    [DATED_WITH_LIMIT, "2027-10-01", "2027-10-01"],
    [DATED_WITH_LIMIT, "2028-02-10", "IMPOSSIBLE"],
    [EVENT_LED, undefined, "UNRESOLVED"],
    [EVENT_LED, "2027-03-15", "2027-03-15"],
    [EVENT_LED, "2027-10-01", "2027-10-01"],
    [EVENT_LED, "2028-02-10", "IMPOSSIBLE"],
  ])("%s, goal met %s: %s", (dsl, tsrGoal, expected) => {
    expect(outcome(dsl, tsrGoal)).toEqual([expected]);
  });
});
