---
name: vestlang
description: Computes equity vesting schedules exactly. Use when asked for vesting dates or share counts, how many shares are vested or unvested as of a date, what a grant's terms (cliff, monthly or quarterly vesting, milestone or event conditions) work out to, or whether a schedule matches disclosed figures such as a proxy footnote or year-end balances. Runs a bundled engine instead of doing date arithmetic by hand. Not needed for conceptual questions about vesting that involve no calculation.
---

# Vestlang

Vestlang is a small language for vesting schedules. You write the terms as a statement; the bundled engine works out the dates and share counts.

**Never work out a vesting date or share count yourself**, not even one that looks trivial or a total to round off an answer. Every figure you give the user comes from tool output. If the engine cannot be run (Node is missing, the file is unreachable) or it fails, stop and say so. Do not fall back to manual arithmetic.

The user usually cannot tell a wrong schedule from a right one. Checking it is your job.

## Workflow

1. **Read [references/grammar.md](references/grammar.md)** before writing any vestlang, every time. Don't write it from memory.
2. **Write the statement** from the user's terms. If they leave out the cadence, the length or a trigger, ask rather than guess. Keep a note of any smaller assumption you make.
3. **Lint it** with `vestlang_lint`. It passes only when `errorFree` is `true`. Fix every error and lint again before going on. `ok: true` is not a pass: lint answers `ok: true` for a broken schedule too. Read warnings and info; they often point at a misreading.
4. **Evaluate it** with `vestlang_evaluate`. It must come back `valid: true`, but that only means the schedule doesn't hand out more than the grant. It can be `true` for a grant that will never vest, so also read:
   - `dead` and each installment's `state`. `RESOLVED` is dated. `UNRESOLVED` has no vesting date yet: never present one, not even the `date` inside its `symbolicDate`. `IMPOSSIBLE` can never vest under the terms and the recorded events. When `dead` is `true`, tell the user which shares are `IMPOSSIBLE` and why, from `deadBlockers`.
   - `pending`: when `true`, the answer depends on an event that isn't on record, even if every installment is dated. Name the event, from `pendingBlockers`.
   - `absenceAssumptions`: the answer stands only while each `message` here holds, such as "ipo did not occur before 2027-01-01". Tell the user, and say whether a contradicting event would move the dates (`grid-shift`) or void the grant (`flips-to-impossible`).
   - `findings`: for example, terms that cover only part of the grant, or an event name whose case doesn't match.
5. **Check it** before presenting it.
   - **The user gave figures** (a disclosed tranche, year-end balances): follow [references/authoring.md](references/authoring.md) and test the schedule against them with `vestlang_verify_observations`. Look at `worstGap`, not only `matches`: the default tolerance is 5% of the grant, wide enough to pass a wrong cadence. On a mismatch, revise and go back to step 3. If you cannot reconcile them, report the discrepancy and do not present the schedule as confirmed.
   - **The user gave no figures**: compare the output with the stated terms: first vesting date and amount, cadence, last vesting date, and, if every installment is dated, that everything vests (`vestlang_evaluate_as_of` on the last date gives a `summary.total_vested` equal to the grant). For a schedule in months or years that starts on the 29th or later, include which day of the month shares vest on (the `vesting_day_of_month` input) among your assumptions. Then show the user the schedule as you interpreted it, with every assumption, and say that it was not checked against independent figures.
6. **Answer the question.** For a point in time use `vestlang_evaluate_as_of`, for a date range `vestlang_vested_between`. They return the totals, so you don't add up installments.

## Running a tool

```
node <skill folder>/scripts/vestlang.mjs <tool> [input.json]
```

- Run it with `node`; don't rely on the file being executable.
- The script path is relative to the folder holding this file. From any other working directory, use its full path.
- The input path is relative to the current directory. Without one, input is read from stdin.
- If your shell cannot see the skill folder, copy `scripts/vestlang.mjs` next to your inputs and run the copy. It needs no other file.

JSON goes in and JSON comes out. To look things up: `--list` prints the tool names, `--describe <tool>` prints one tool's description and input schema, `--version` prints the build.

| Exit | Meaning | What to do |
| --- | --- | --- |
| 0 | The tool answered, on stdout | Read `ok`. `ok: false` is an answer, not a failure: `error.message` says why, such as a syntax error. |
| 2 | The call was refused | The JSON error on stderr says what to fix. Fix it and retry. |
| 1 | The tool failed | Check the input for an out-of-range value: `vestlang_add_period` and `vestlang_resolve_offset` fail this way when the date passes the year 9999. Otherwise stop and report the message. |

A misspelt optional field at the top level of the input is ignored, not refused, so check names against the schema. `vestlang_evaluate_as_of` uses today when `as_of` is missing.

**Many grants:** pass an array of inputs to get an array of answers in the same order, in one run. If any element is refused or fails (exit 2 or 1), no results are printed and the error gives the index. Exit 0 doesn't mean every element is good: read each one as you would a single answer (`ok`, then `errorFree` for lint, or `valid` and `dead` for an evaluation).

## Worked example

*"4,800 options granted January 15, 2025, monthly over four years with a one-year cliff. The company reported 2,500 unvested at the end of 2026. How many were vested on June 30, 2026?"*

Lint the statement:

```bash
node scripts/vestlang.mjs vestlang_lint <<'JSON'
{ "dsl": "VEST OVER 48 months EVERY 1 month CLIFF 12 months" }
JSON
```

`errorFree` is `true`, so evaluate it:

```bash
node scripts/vestlang.mjs vestlang_evaluate <<'JSON'
{
  "dsl": "VEST OVER 48 months EVERY 1 month CLIFF 12 months",
  "grant_date": "2025-01-15",
  "grant_quantity": 4800
}
JSON
```

`valid` is `true` and `findings` is empty. The first installment is 1,200 on 2026-01-15, then 100 a month until 2029-01-15, as the terms say. The user gave a figure, so test against it:

```bash
node scripts/vestlang.mjs vestlang_verify_observations <<'JSON'
{
  "dsl": "VEST OVER 48 months EVERY 1 month CLIFF 12 months",
  "grant_date": "2025-01-15",
  "grant_quantity": 4800,
  "observations": [{ "kind": "balance", "date": "2026-12-31", "unvested": 2500 }]
}
JSON
```

`matches` is `true` with a `worstGap` of 0. Now the question itself:

```bash
node scripts/vestlang.mjs vestlang_evaluate_as_of <<'JSON'
{
  "dsl": "VEST OVER 48 months EVERY 1 month CLIFF 12 months",
  "grant_date": "2025-01-15",
  "grant_quantity": 4800,
  "as_of": "2026-06-30"
}
JSON
```

`summary.total_vested` is 1700. Answer: 1,700 vested and 3,100 unvested on June 30, 2026; the schedule matches the reported year-end balance exactly. That balance was taken after the cliff date, and the same schedule without a cliff matches it equally well. So tell the user it does not confirm the one-year cliff, which comes only from the description.

## Other tasks

- **A complete list of tranches, no terms:** `vestlang_infer_schedule` finds the statement. Pass its returned `context` to `vestlang_evaluate` along with the `dsl`. It assumes the list is the whole grant; for a few known figures, use `vestlang_verify_observations`.
- **Explaining an existing statement:** `vestlang_compile` shows its structure.
- **A date question alone:** `vestlang_add_period`, `vestlang_date_diff`, `vestlang_resolve_offset`, `vestlang_resolve_vesting_day`.
- **Storing a schedule and updating it as events happen:** `vestlang_persist`, then `vestlang_rehydrate`.

## References

Read the grammar first. Open the others only when the task needs them.

| File | Read it when |
| --- | --- |
| [references/grammar.md](references/grammar.md) | Before writing any vestlang: every clause, worked translations from plain English, and mistakes that fail validation. |
| [references/authoring.md](references/authoring.md) | The description is loose or comes with a few known figures: how to draft, verify and refine, and what to do when the figures fit more than one schedule. |
| [references/examples.md](references/examples.md) | You want a pattern for an intent, such as a milestone start or parallel schedules. The grammar wins where they differ. |
| [references/evaluation.md](references/evaluation.md) | Interpreting `vestlang_evaluate` output: the `storable` and `resolvesTo` verdicts, pending or impossible installments, absence assumptions. |
| [references/common-queries.md](references/common-queries.md) | Answering totals, date-window or date-arithmetic questions: the summary fields, refusal codes and date tools. |
| [references/ast.md](references/ast.md) | Working with `vestlang_parse` or `vestlang_compile` output. |
| [references/spec.md](references/spec.md) | Asked why the language exists or how it maps to the Open Cap Table (OCT) schema. |
| [references/tools.md](references/tools.md) | You need a tool's exact input fields or what its output means. It is long: go to the tool's own section. |

The guides and `--describe` output were also written for an MCP server. Read their terms this way:

- "Call `vestlang_x`" means run that tool with the script.
- `isError: true` means a non-zero exit.
- A resource address (it starts with `vestlang:`) means a file under `references/`:

| Address ends in | File |
| --- | --- |
| `docs/grammar`, `docs/spec`, `docs/evaluation`, `docs/ast`, `docs/authoring` | the same name plus `.md` |
| `examples/valid-statements` | `examples.md` |
| `examples/common-queries` | `common-queries.md` |
