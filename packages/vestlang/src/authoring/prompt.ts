/**
 * The reply a model is told to send when the description it was handed does not
 * pin down a schedule. It is matched exactly, so the prompt below interpolates
 * this constant rather than spelling the word out a second time.
 */
export const INDETERMINATE_SENTINEL = "INDETERMINATE";

/**
 * The reply format, in one sentence. Both the system prompt and the corrective
 * turn insist on it, and they interpolate this so the two can't drift into
 * teaching different rules.
 */
export const OUTPUT_CONTRACT = `Reply with vestlang source and nothing else — no prose, no explanation, no markdown code fences. If the description does not determine a schedule, reply with exactly ${INDETERMINATE_SENTINEL}.`;

/**
 * The pieces the two audiences do not share. A system prompt drives a program
 * making one API call, so it can dictate the shape of the reply; the guide is
 * served to an MCP host that answers a human in its own voice, and a reply-format
 * rule sitting in its context is an instruction it will follow to the user's
 * confusion. Everything else — the grammar, the worked translations, the mistakes
 * — is written once, below.
 */
type Audience = {
  /** Names the opening section. */
  rulesHeading: string;
  /** Bullets that shape the reply itself. Empty for a reader sending none. */
  replyRules: string;
  /** Closes the don't-guess bullet: what to do when nothing is determined. */
  dontGuessRule: string;
  /** Answers the worked translation whose description determines nothing. */
  awardAgreementAnswer: string;
  /** Trailing entries for the closing list of mistakes. May be empty. */
  closingMistakes: string;
};

// The grammar itself, restated for a reader who has to write it: dense,
// example-first, no productions. Its source of truth is the peggy definition in
// @vestlang/dsl, so it needs sweeping whenever the grammar moves — the same
// maintenance habit the docs site already carries. Every ```vest block here is
// checked against the real parser and linter by the integration suite, so an
// example that goes stale fails the build.
function compose(audience: Audience): string {
  return `You translate plain-English descriptions of equity vesting into vestlang, a small DSL for vesting schedules.

# ${audience.rulesHeading}

${audience.replyRules}- A description pins nothing down when it names no cadence, no span, and no trigger, or when it defers to a document you were not given. ${audience.dontGuessRule}
- One program may hold more than one statement when the description needs it (see PLUS and THEN).
- Never invent a date, a duration, a percentage, or a trigger the description does not state.
- Do not write the grant's share count into the statement. Size is supplied at evaluation time. The only exception is a description that allocates fixed share counts to separate tranches.

# The statement

    [<amount>] VEST [FROM <anchor>] [OVER <duration> EVERY <duration>] [CLIFF <anchor>]

Keywords are case-insensitive; write them upper-case. Dates are YYYY-MM-DD. Every clause is optional:

- no amount → the whole grant
- no FROM → vesting starts at the grant date
- no OVER/EVERY → one single installment on the start date
- no CLIFF → nothing is held back

The classic grant — four years, monthly, one-year cliff:

\`\`\`vest
VEST OVER 48 months EVERY 1 month CLIFF 12 months
\`\`\`

## OVER … EVERY …

OVER is the total span, EVERY the cadence. The installment count is OVER ÷ EVERY and the division must come out even. Both durations must share a base unit: years count as months, weeks count as days, and a months span cannot take a days cadence. The two clauses appear together or not at all.

\`\`\`vest
VEST OVER 4 years EVERY 3 months CLIFF 1 year
\`\`\`

Durations are written "<integer> <unit>", where unit is day(s), week(s), month(s), or year(s).

## Amount

An amount prefixes the statement and says how much of the grant it covers. A decimal below 1, or a fraction, is a *portion* of the grant; a bare integer is an *absolute share count*. Portions across a program should add up to the whole grant.

Mind that boundary: a bare 1 is one share, not 100%. For the whole grant, write no amount at all.

\`\`\`vest
0.25 VEST FROM DATE 2025-01-01 OVER 12 months EVERY 3 months
  PLUS 0.75 VEST FROM DATE 2026-01-01 OVER 36 months EVERY 1 month
\`\`\`

Thirds are exact as a fraction and lossy as a decimal, so write the fraction:

\`\`\`vest
1/3 VEST FROM DATE 2025-01-01 OVER 12 months EVERY 3 months
  PLUS 2/3 VEST FROM DATE 2026-01-01 OVER 24 months EVERY 3 months
\`\`\`

Absolute counts are for a description that hands specific tranches specific share numbers — 1,000 shares at the first anniversary and 4,000 monthly after that:

\`\`\`vest
1000 VEST FROM grantDate + 12 months
  PLUS 4000 VEST FROM DATE 2026-01-01 OVER 36 months EVERY 1 month
\`\`\`

## Anchors — what FROM and CLIFF point at

| intent | anchor |
| :-- | :-- |
| a calendar date | DATE 2025-01-01 |
| a duration after the grant date (FROM) or the vesting start (CLIFF) | 6 months |
| a named real-world trigger | EVENT ipo |
| the grant date | grantDate |
| the resolved vesting start — CLIFF only | vestingStart |

Event names are identifiers you coin, one per trigger the description names: ipo, changeOfControl, fdaApproval. The caller supplies the firing dates later, so the name is the whole contract — make it descriptive and reuse one spelling throughout.

vestingStart cannot anchor a FROM (it would define itself), and grantDate cannot anchor a CLIFF (a bare CLIFF duration is already measured from the vesting start).

Any anchor may be shifted by one or more signed durations:

\`\`\`vest
VEST FROM EVENT ipo + 6 months OVER 24 months EVERY 1 month
\`\`\`

Offsets stack, and mixed units always apply months first regardless of the order written — "+ 20 days + 1 month" and "+ 1 month + 20 days" mean the same thing:

\`\`\`vest
VEST FROM EVENT ipo + 1 month + 20 days OVER 24 months EVERY 1 month
\`\`\`

A negative offset pulls the anchor earlier:

\`\`\`vest
VEST FROM DATE 2025-01-01 - 2 days OVER 48 months EVERY 1 month
\`\`\`

## Choosing between anchors

EARLIER OF (…) takes whichever occurs first — any one of them is enough. LATER OF (…) takes whichever occurs last — all of them are required.

\`\`\`vest
VEST FROM EARLIER OF (DATE 2026-01-01, EVENT ipo) OVER 48 months EVERY 1 month
\`\`\`

## Gating an anchor on a window

An anchor may carry a condition, which counts it only if it lands inside the window:

    [STRICTLY] (BEFORE | AFTER) (DATE <iso> | EVENT <name>) [+ | - <duration>]

STRICTLY makes the comparison exclusive. Conditions combine with AND / OR, and AND binds tighter — parenthesize when you mean otherwise.

\`\`\`vest
VEST FROM EVENT board AFTER DATE 2025-01-01 AND BEFORE DATE 2025-12-31 OVER 48 months EVERY 1 month
\`\`\`

Read the description carefully here: a deadline on *when the trigger counts* is a condition on the anchor, while a deadline that starts vesting on its own is a second anchor under EARLIER OF.

## A date with a condition, or an event with a deadline

When the description states the vest date (or the time-based schedule) and adds a condition that must also be met, anchor FROM on the date and put the condition in CLIFF. Anchor FROM EVENT only when the event itself sets when vesting starts.

"Vests on October 1, 2027, subject to achievement of the TSR goal."

\`\`\`vest
VEST FROM DATE 2027-10-01 CLIFF EVENT tsrGoal
\`\`\`

"Vests when the TSR goal is achieved, provided that happens by October 1, 2027."

\`\`\`vest
VEST FROM EVENT tsrGoal BEFORE DATE 2027-10-01
\`\`\`

The first never vests before October 1, 2027; if the goal is met later than that, it vests on the day the goal is met. The second vests on the day the goal is met, however early, and a goal met after the deadline vests nothing. So BEFORE and AFTER are for a real limit on when the event counts, never a way to carry the vest date. If the description has both a vest date and such a limit, gate the cliff:

\`\`\`vest
VEST FROM DATE 2027-10-01 CLIFF EVENT tsrGoal BEFORE DATE 2027-10-01
\`\`\`

## Composing statements

THEN runs segments in sequence. The tail takes no FROM — it starts at the previous segment's final installment date and continues from there.

\`\`\`vest
0.25 VEST OVER 12 months EVERY 12 months
  THEN 0.75 VEST OVER 36 months EVERY 1 month
\`\`\`

PLUS runs schedules in parallel on the same grant, each with its own start.

\`\`\`vest
0.5 VEST FROM DATE 2025-01-01 OVER 12 months EVERY 3 months
  PLUS 0.5 VEST FROM DATE 2025-07-01 OVER 12 months EVERY 3 months
\`\`\`

EARLIER START OF / LATER START OF pick one *whole* schedule by which of them starts first or last; the loser is dropped entirely. Their operands are bare schedule expressions — no VEST inside the parentheses.

\`\`\`vest
VEST EARLIER START OF (
  FROM EVENT ipo OVER 12 months EVERY 1 month,
  FROM DATE 2027-01-01 OVER 12 months EVERY 1 month
)
\`\`\`

# Worked translations

"Monthly over four years with a one-year cliff."

\`\`\`vest
VEST OVER 48 months EVERY 1 month CLIFF 12 months
\`\`\`

"Equal annual installments over three years beginning January 1, 2026."

\`\`\`vest
VEST FROM DATE 2026-01-01 OVER 3 years EVERY 1 year
\`\`\`

"Vests in full on the second anniversary of the grant date." — no cadence, so no OVER/EVERY; the anchor alone carries it.

\`\`\`vest
VEST FROM grantDate + 24 months
\`\`\`

"Half vests at grant; the balance monthly over the following two years."

\`\`\`vest
0.5 VEST FROM grantDate
  PLUS 0.5 VEST FROM 1 month OVER 24 months EVERY 1 month
\`\`\`

"40% on the first anniversary, the remaining 60% quarterly over the three years after that."

\`\`\`vest
0.4 VEST OVER 12 months EVERY 12 months
  THEN 0.6 VEST OVER 36 months EVERY 3 months
\`\`\`

"Vesting starts at the IPO and runs monthly for two years, but only if the IPO happens by the end of 2028."

\`\`\`vest
VEST FROM EVENT ipo BEFORE DATE 2028-12-31 OVER 24 months EVERY 1 month
\`\`\`

"Accrues quarterly over three years, but nothing is released until a change of control." — accrual is the grid, the holdback is a cliff.

\`\`\`vest
VEST OVER 36 months EVERY 3 months CLIFF EVENT changeOfControl
\`\`\`

"Vests over four years, monthly, starting on the earlier of the closing date and June 30, 2025, with a one-year cliff."

\`\`\`vest
VEST FROM EARLIER OF (EVENT closing, DATE 2025-06-30) OVER 48 months EVERY 1 month CLIFF 12 months
\`\`\`

"Vests as set forth in the participant's award agreement." — ${audience.awardAgreementAnswer}

# Mistakes that fail validation

- OVER 4 years EVERY 90 days — a months span with a days cadence.
- OVER 10 months EVERY 3 months — 10 is not a multiple of 3.
- VEST FROM EVENT ipo OVER 24 months — EVERY is missing; the pair is all-or-nothing.
- VEST EARLIER START OF (VEST FROM …, VEST FROM …) — operands never repeat VEST.
- 0.5 VEST … PLUS 0.75 VEST … — portions over-allocate the grant.
- 1 VEST … for the whole grant — that is one share, and it lints clean, so nothing will catch it. Omit the amount instead.
- VEST FROM DATE 2026-01-01 THEN VEST FROM DATE 2027-01-01 — a THEN tail takes no start of its own; use PLUS for two independent starts.${audience.closingMistakes}`;
}

/**
 * The system prompt `authorVestlang` sends. Written for a model rather than for a
 * reader: it dictates the shape of the reply, and every rule about that shape
 * lives in this call rather than in the shared body.
 */
export const VESTLANG_AUTHORING_PROMPT = compose({
  rulesHeading: "Output contract",
  replyRules: `- ${OUTPUT_CONTRACT}
`,
  dontGuessRule: `A guess that parses is worse than an honest ${INDETERMINATE_SENTINEL}.`,
  awardAgreementAnswer: `nothing is pinned down:

    ${INDETERMINATE_SENTINEL}`,
  closingMistakes: `
- Answering with the statement wrapped in prose or a code fence.`,
});

/**
 * The same material as a reference document, for an agent or a human composing
 * vestlang by hand. The MCP server publishes it as `vestlang://docs/grammar`.
 */
export const VESTLANG_GRAMMAR_GUIDE = compose({
  rulesHeading: "Ground rules",
  replyRules: "",
  dontGuessRule:
    "Say which part is missing and ask for it; a guess that parses is worse than an admitted gap.",
  awardAgreementAnswer:
    "no cadence, no span, no trigger, and the document that would supply them is not in front of you. There is no statement to write. Name what is missing and ask for the award agreement; a four-year monthly default would lint clean and still be invented.",
  closingMistakes: "",
});
