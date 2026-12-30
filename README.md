# Vestlang

> **A domain-specific language for modeling equity vesting schedules — and a canonical engine that compiles them to exact share counts.**

[Documentation](https://mattcantor.github.io/vestlang/)

---

Every cap-table system models vesting a little differently, and the hardest part — the
*contingent* bits, like vesting that waits on an IPO or starts at the *later of* a date and
an event — usually can't be written down at all until the event happens. Vestlang tackles
both halves:

- **A DSL** for *writing* vesting intent, contingency included — **combinators** like
  `LATER OF` / `EARLIER OF`, event gates, and conditional starts (a combinator is an
  operator over anchors, e.g. "the later of 12 months and `EVENT "ipo"`").
- **A canonical engine** (`@vestlang/core`) for the result. Vestlang first resolves the
  intent against runtime (the grant date, share count, which events have fired). The engine
  then *compiles* a resolved template, with no combinators left in it, to exact integer shares.

The engine's template is a proposed **interchange** — a single, exact schedule format that
different cap-table tools can produce and consume, deliberately shaped to track Carta's
production cap-table schema. The DSL is where the contingency that an interchange *can't*
hold gets expressed and then resolved down to it.

```ts
import { parse, normalizeProgram, evaluateStatement } from "@vestlang/vestlang";

const program = normalizeProgram(parse("VEST OVER 4 years EVERY 1 month CLIFF 1 year"));
const schedule = evaluateStatement(program[0], {
  events: { grantDate: "2025-01-01" },
  grantQuantity: 4800,
  asOf: "2026-04-16",
});
// → 1,200 shares vest at the 1-year cliff (2026-01-01), then 100/month for 36 months.
//   37 installments that telescope exactly to 4,800 (the rounded shares sum to the
//   grant with no drift).
```

---

## How it works

The pipeline turns a DSL string into a classified, exactly-allocated schedule:

```
DSL string ──parse──▶ raw AST ──normalizeProgram──▶ Program (rich AST)
                                   │
                 resolve combinators vs. runtime, then CLASSIFY
                                   ▼
                          EvaluatedSchedule — two verdicts side by side:
                            storable     — what a record keeper can STORE
                                           (firing-invariant; safe to persist)
                            resolvesTo   — what it RESOLVES TO, given known events
                          + absenceAssumptions, findings, installments, blockers
```

### Three layers

The codebase splits along one precise line, *resolve* vs. *substitute*. Vestlang resolves.
The engine substitutes, and is itself two layers, the compiler and the math under it:

- **The math (`@vestlang/vesting-math`)** steps dates, lays a schedule out on its grid (the
  dates its installments fall on), allocates whole shares, computes in exact fractions, and
  reads stored decimals. It isn't published on its own. Its code is included in the build of
  each published package that uses it, `@vestlang/core` included, and vestlang's own packages
  also import it directly.
- **The compiler (`@vestlang/core`) *substitutes*.** Given a fixed, combinator-free template
  + runtime + share count, it plugs in the values and allocates exactly — deterministically,
  one template + runtime → one installment set. It never sees a combinator, a symbolic date,
  or an "unresolved" state. Its template is the canonical interchange. It also validates templates and runtimes, defines the template
  and runtime types, and defines the reserved start date that stands in while a vesting start
  waits on an event.
- **Vestlang *resolves*.** Everything to do with the DSL is here: parsing, resolving
  combinators and events, classifying, linting, and inferring a program from its
  installments. The resolving is done in `@vestlang/evaluator`. Combinators
  let runtime *select the structure itself* — `LATER OF (12mo, EVENT "ipo")` becomes a
  different schedule depending on which date wins. The resolver evaluates that against
  runtime and then **classifies** the result into two verdicts side by side — what's
  storable (firing-invariant) and what it resolves to given the events known.

Think of it like a source language and an IR: the DSL expresses *contingency and intent*
that the resolved interchange can't *hold*; the engine is the exact, validated target that
multiple producers can share.

### Agreement between the two calculations

Installments are calculated in two places. When a program fits one template, vestlang hands
that template to the compiler. When it doesn't, vestlang lays the statements out and
allocates the shares itself, using the same math package. A program that fits a template can
be calculated both ways, and the answers should match.

`packages/evaluator/tests/rules-match-compile.test.ts` checks this. It generates a large set
of schedules and, for those that fit one template, requires vestlang's own calculation and the
compiler to give the same dated installments when both start from the template's stored
percentages. It does not cover whether a schedule that has been saved and reloaded agrees with live
evaluation.

Stored percentages are rounded to ten decimal places, so on a very large grant a share such
as one third can come out slightly different from the exact fraction: 1/3 of
1,000,000,000,000 shares gives 333,333,333,400, not 333,333,333,333. When a schedule resolves
to a template and this changes a statement's share count, vestlang adds a warning; see
"Stored percentages on very large grants" under
[The evaluator](apps/docs/docs/evaluation.md#the-evaluator).

Separately, `pnpm check:engine-isolated` copies the compiler and the math package to an empty
directory outside the repository, then installs, builds, typechecks and tests them there. That
shows the engine needs nothing else from this repository.

### Two classifications

Every evaluated schedule comes back with **two verdicts**, because "what can a record
keeper *store* for this" and "what does it *resolve to* right now" are different questions:

- **`storable`** — computed *without reading firings*, so a
  later event can never change it. Values: `template`, `events-only`, `unrepresentable`
  (no storable form even as bare events — a cross-unit deferred cliff, or a `THEN` tail
  behind an unfired start; an event-anchored cliff is *not* one of these — it stores as a
  `template`), `impossible` (a structural contradiction).
- **`resolvesTo`** — what it works out to, given the events currently known.
  Values: `template`, `events-only`, `unresolved` (pending on an unfired event),
  `impossible`.

They can differ for one schedule: a gated start `FROM DATE 2025-01-01 BEFORE EVENT "ipo"`
is a storable `template`, but if `ipo` is already on record *before* that date it resolves
to `impossible`. The flattened consumer view derives three reads — `representable` (from
storable), `pending` (from blockers; a `template` can be pending), `valid` (allocation ≤
grant) — so read each from its own flag, never from a `status`. Each installment also
carries its own `state` of `RESOLVED`, `UNRESOLVED`, or `IMPOSSIBLE`.

A schedule also discloses its **absence assumptions** — the events the resolves-to reading
is taking to be absent (each `{ eventId, through }`) — so a later or backdated firing that
would change the answer is surfaced, not silent. (A `BEFORE`/`AFTER` proviso against an
unfired event is *pending*, never silently satisfied or impossible — it could still be
recorded later. `impossible` is reserved for structural contradictions, like a date forced
before a strictly earlier one.)

**Template recovery.** `events-only` is a verdict about *authored structure*, not the
realized numbers — and some events-only programs project a stream that *does* have a
single-template form (two overlapping absolute-date grids that are really one cadence, say).
The default program evaluation — `evaluateProgramWithRecovery` and the MCP
`vestlang_evaluate` tool — re-infers that template and, when it reproduces the projection
exactly, publishes `template` with a `recovered` note, turning a lossy
`events-only` back into a clean canonical form. The rescue is sound only for
firing-invariant programs (no event anchors), so contingent schedules are never collapsed; the
raw, recovery-free classification still reports the structural verdict.

---

## Packages

Three packages are **published**; the rest are internal building blocks, inlined at build
time into whichever published package needs them and never published on their own.

| Package | Published | Role |
|---|:---:|---|
| **`@vestlang/vestlang`** | ✅ | The umbrella toolkit — parse, normalize, evaluate, lint, stringify, infer. The package you install. |
| **`@vestlang/core`** | ✅ | The standalone reference compiler (dual CJS/ESM): a resolved, combinator-free template + a per-grant runtime → exact integer installments, with structural + runtime validation. Consumable on its own. |
| **`@vestlang/mcp-server`** | ✅ | The MCP server — the whole pipeline as tools, plus the grammar and spec as resources. Launched by an MCP host with `npx`, not installed as a library. |
| `@vestlang/vesting-math` | — | The math under the compiler, also used directly by vestlang: stepping dates, laying a schedule out on its grid, allocating whole shares, exact fractions, reading stored decimals |
| `@vestlang/conditions` | — | Static analysis of BEFORE/AFTER conditions, shared by the linter and the evaluator: the rule for a single comparison, and whether a gate can ever be satisfied (empty date windows, an event compared with itself) |
| `@vestlang/dsl` | — | PEG grammar + parser |
| `@vestlang/normalizer` | — | Raw AST → normalized canonical AST |
| `@vestlang/evaluator` | — | The resolver/classifier |
| `@vestlang/inferrer` | — | The inverse: observed tranches → best-fit DSL (analytic hypothesize-and-verify) |
| `@vestlang/recover` | — | Template recovery: composes evaluator + inferrer to rescue an `events-only` program into a template when its projection has one |
| `@vestlang/pipeline` | — | The shared consumer layer the tools and the docs playground route through — parse → context → evaluate → view, behind one structured error model |
| `@vestlang/tools` | — | The vestlang tools, defined once — name, description, input schema, and handler for each, with no MCP types. The MCP server registers from this table |
| `@vestlang/linter` · `@vestlang/stringify` · `@vestlang/types` | — | Diagnostics · DSL rendering · shared types |

The MCP server lives in `apps/mcp-server`; `apps/docs` stays private. Every app
orchestrates the engine through `@vestlang/pipeline` rather than wiring the parse → evaluate →
present steps itself, so they can't drift. The MCP server and the skill runner get there
through `@vestlang/tools`; the docs playground calls it directly.

`apps/skill`, also private, builds a command-line runner over that same tool table: JSON in,
JSON out, in a single file that needs only Node. Its build then puts that file together with
the instructions in `skill/SKILL.md` and the reference guides as a Claude skill folder
(`dist/skill/vestlang/`), and zips it (`dist/vestlang.zip`). To download and install it, see
[As a Claude skill](#3-as-a-claude-skill).

> The umbrella is published as `@vestlang/vestlang` today; the unscoped `vestlang` name is
> the intended target (pending a registry clearance).

---

## Using it

### 1. As a library

```bash
npm install @vestlang/vestlang      # or: pnpm add @vestlang/vestlang
```

```ts
import { parse, normalizeProgram, evaluateStatement } from "@vestlang/vestlang";

const program = normalizeProgram(parse('VEST OVER 4 years EVERY 1 month CLIFF 1 year'));
const schedule = evaluateStatement(program[0], {
  grantDate: "2025-01-01",     // the grant-date anchor (its own field)
  events: {},                  // named events the DSL references, e.g. { ipo: "2027-06-01" }
  grantQuantity: 4800,
  asOf: "2026-04-16",          // the scenario clock (required)
  // optional: vesting_day_of_month
});

schedule.storable.status;       // storable:    "template" | "events-only" | "unrepresentable" | "impossible"
schedule.resolvesTo.status;        // resolves-to: "template" | "events-only" | "unresolved" | "impossible"
schedule.resolvesTo.installments;  // [{ amount, date, meta: { state } }, ...]
schedule.absenceAssumptions;       // [{ eventId, through }, ...] — events assumed not yet fired
```

`toScheduleView(schedule)` flattens this into the shape the MCP server and docs playground
show — both verdicts, the `representable` / `pending` / `valid` flags, the installments and blockers,
and rendered messages for findings and absence assumptions.

`evaluateStatement` classifies one statement at a time. To collapse a whole multi-statement
program into a **single** schedule and read its program-level fidelity verdict, use
`evaluateProgramWithRecovery(program, ctx)` — the default, which also recovers an `events-only`
program into a template when its projection has one — or `evaluateProgram(program, ctx)` for the
raw classifier verdict. The engine itself is reachable as `core`:

```ts
import { core } from "@vestlang/vestlang"; // or: import * as core from "@vestlang/core"
```

Reach for `@vestlang/core` directly when you already hold a resolved, combinator-free
template — e.g. another cap-table tool consuming the interchange — and just need to
compile it down to exact integer installments, skipping the DSL entirely. It ships dual
CJS/ESM (the rest of the toolkit is ESM-only) so even CommonJS consumers can depend on the
compiler. (Core is built on `@vestlang/vesting-math`, which does the date and share
arithmetic, and includes that code in its own build, so you install nothing extra for it.) The
[core README](packages/core/README.md) documents every export.

### 2. As an MCP server

`@vestlang/mcp-server` exposes the full pipeline as Model Context Protocol tools —
parsing, compilation, evaluation, verification, linting, stringifying, inference, and
date math — and publishes the grammar/spec/examples as resources. The package README
carries the full tool list. This is the surface for driving vestlang from an LLM agent.
Point an MCP host at it:

```json
{
  "mcpServers": {
    "vestlang": { "command": "npx", "args": ["-y", "@vestlang/mcp-server"] }
  }
}
```

### 3. As a Claude skill

The skill is a zip that teaches Claude to work with vesting schedules: instructions, the
language guides, and the same tools as the MCP server in one file that Claude runs itself.

**Choose it over the MCP server when** you don't want to host a server, when the grant data
should stay in the session, or when you have many grants to work through in one run.

**Choose the MCP server instead when** Claude has no code-execution sandbox to run the file
in, or when you want updates to arrive on their own. An installed skill never updates itself:
a new version means uploading a new zip.

**Download** `vestlang-skill-<version>.zip` from this repo's
[GitHub releases](https://github.com/MattCantor/vestlang/releases). The skill's releases are
the ones tagged `skill-v<version>`.

**Install** it by uploading the zip in Claude's skill settings, or have an organization admin
provision it.

**Check which version is installed** by asking Claude to run the skill's script with
`--version`. It prints the version and the commit it was built from. The number is the
`@vestlang/mcp-server` version, and a skill and a server at the same version give the same
answers.

---

## Examples

All grants below use a grant date of **2025-01-01**. Outputs are produced by the engine.

### Time-based vesting with a cliff → `template`

`VEST OVER 4 years EVERY 1 month CLIFF 1 year` over 4,800 shares:

| Amount | Date | State |
|---:|:---|:---|
| 1,200 | 2026-01-01 | RESOLVED *(cliff lump)* |
| 100 | 2026-02-01 | RESOLVED |
| … | … *(34 more)* | … |
| 100 | 2029-01-01 | RESOLVED |

37 installments, telescoping to exactly 4,800.

### Event-gated cliff → a pending `template` until the IPO fires

`VEST OVER 4 years EVERY 1 month CLIFF LATER OF (+12 months, EVENT ipo)` over 4,800 shares.
The cliff is the *later* of 12 months and the IPO. (Both verdicts are `template`: an
event-held cliff stores as a time `cliff` plus the gate in `event_condition`, so it has a
storable form — it's just held pending until the event arrives.)

**IPO fired on 2026-06-15** → the cliff lands there; everything before it lumps:

| Amount | Date | State |
|---:|:---|:---|
| 1,700 | 2026-06-15 | RESOLVED *(cliff lump)* |
| 100 | 2026-07-01 | RESOLVED |
| … | … | … |

**IPO not yet fired** → `pending: true`, every installment emitted symbolically. The
+12-month floor is a *lower bound* the IPO can only push later, so it binds at realization —
but the pending symbolic dates currently sit at their raw grid positions, not lifted to that
floor (what they should show is an open question, [#447](https://github.com/MattCantor/vestlang/issues/447)):

| Amount | Symbolic date | State | Unresolved |
|---:|:---|:---|:---|
| 100 | `{ UNRESOLVED_CLIFF, 2025-02-01 }` | UNRESOLVED | `EVENT ipo` |
| 100 | `{ UNRESOLVED_CLIFF, 2025-03-01 }` | UNRESOLVED | `EVENT ipo` |
| … | … | … | … |

…with a blocker: `{ type: "EVENT_NOT_YET_OCCURRED", event: "ipo" }`. Supply the event —
`events: { ipo: "2026-06-15" }` (or set `asOf` to model a scenario) — and the same schedule
resolves to the table above. That "schedule known, runtime not yet" span is the default
state of equity, and the DSL owns all of it.

### Graded, multi-statement → one `template`

A 5 / 15 / 40 / 40 graded schedule, written as four statements, collapses to a single
template (no fan-out) — `vestlang_evaluate`, 100 shares:

| Amount | Date | State |
|---:|:---|:---|
| 5 | 2026-01-01 | RESOLVED |
| 15 | 2027-01-01 | RESOLVED |
| 40 | 2028-01-01 | RESOLVED |
| 40 | 2029-01-01 | RESOLVED |

Both verdicts `template`.

### Two overlapping absolute starts → recovered to `template`

Two independent absolute-date grids classify `events-only` on structure alone — but their
realized projection can still have a single-template form, and the default program evaluation
recovers it. `0.5 VEST FROM DATE 2025-01-01 OVER 12 months EVERY 12 months PLUS 0.5 VEST FROM DATE 2025-07-01 OVER 12 months EVERY 12 months` over 100 shares — `vestlang_evaluate`:

| Amount | Date | State |
|---:|:---|:---|
| 50 | 2026-01-01 | RESOLVED |
| 50 | 2026-07-01 | RESOLVED |

Both verdicts `template` — **recovered** from `events-only`, because the two grids are really
one 6-month cadence: `100 VEST FROM DATE 2025-07-01 OVER 12 months EVERY 6 months`. The raw
classifier (`evaluateProgram`) still reports `events-only`; recovery is a property of the
default program surfaces and only fires when the inferred template reproduces the projection
exactly.

### Genuinely `events-only` (no recovery)

When the grids interleave into a stream with no single-template form, recovery correctly
declines and the verdict stays `events-only`. Two monthly grids on different days of the
month — the 1st and the 15th — `0.5 VEST FROM DATE 2024-01-01 OVER 4 months EVERY 1 month PLUS 0.5 VEST FROM DATE 2024-01-15 OVER 4 months EVERY 1 month`:

| Amount | Date | State |
|---:|:---|:---|
| 100 | 2024-02-01 | RESOLVED |
| 100 | 2024-02-15 | RESOLVED |
| … | … *(6 more, alternating)* | … |

Both verdicts `events-only` — *"Two independent absolute-date vesting grids on one grant."*
(More than one distinct start origin on a grant is the other genuine `events-only` case.
An event-anchored cliff, `CLIFF EVENT ipo`, is *not* one — it now stores and resolves as a
`template`, the event hold riding in the cliff's `event_condition`.)

### The inverse: tranches → DSL

`inferSchedule` reconstructs a best-fit vestlang program from an observed array of
`{ date, amount }` tranches by **analytic hypothesize-and-verify**: candidate
templates are derived in closed form from the stream's date lattice and cumulative
sums — a plain uniform train, a cliff, a pre-grant fold, a per-segment-cadence
`THEN` chain, or a single dated lump — and each is verified by evaluating it back
through the real engine and checking it reproduces the input exactly. The first
verifying candidate in a fixed preference order wins. When no single schedule fits,
a bounded **PLUS-cover** search runs before the fallback: it peels a dominant
uniform train off the stream, re-reads the remainder with the same families, and
emits the layers as one `PLUS` program when the assembled result reproduces the
input exactly (at most three statements, always fewer than one per date). Anything
still unrecognized becomes a literal per-date list (projection-lossless by
construction). It returns the `dsl`, a tagged `decomposition` (one component per
statement, labelled by the family that recovered it), and diagnostics (residual
error, detected day-of-month convention, and a `recoveryMode` naming the emission
shape: `single-schedule`, `then-chain`, `plus-cover`, or `literal`).

It recovers more than parallel components. When the tranches read as **one schedule
whose rate or cadence changes over time** — back-to-back segments on a continuing grid,
each picking up where the last left off — the inferrer emits a single `THEN` chain
rather than a stack of independent dated grids. So a stream like `100, 100, 200, 200, 100, 100`
(a monthly rate that doubles for two months, then returns) comes back as one schedule
that classifies as `template`, not as overlapping grids stuck at `events-only`. The chain
form also leaves the month-end handoffs to the engine, so a rate change that lands on a
short month (the 31st springing back to Feb 28/29) still stitches into one template.

This inverse is the engine behind **template recovery** above: when an `events-only` program
projects a stream the inferrer can re-cover as one template, the default program surfaces feed
the projection back through `inferSchedule` and re-classify the result.

---

## Development

```bash
pnpm install
pnpm build      # turbo build across all packages
pnpm test       # turbo test
```

This is a pnpm + turbo monorepo. The published packages and `@vestlang/types` build with
`tsdown` (`@vestlang/core` as dual CJS/ESM); most internal packages, including
`@vestlang/vesting-math`, build with `tsc`. Releases run through Changesets.

To check the `vest` code blocks in a single markdown file, run this after `pnpm build`:

```bash
node scripts/lint-vest-blocks.mts <markdown-file>
```

It prints each syntax error as `<file>:<line>:<column>: <severity>: <ruleId>: <message>`, a
format an editor linter can parse.

The run that publishes a new `@vestlang/mcp-server` version to npm also creates the skill's
GitHub release. Create that release by hand in two cases: the skill job fails and re-running
it doesn't help, or the publishing job fails after npm has accepted the version (a rerun finds
it already published and skips the skill). Download the run's `vestlang-skill` artifact, unzip
it once to get `vestlang.zip`, rename that to `vestlang-skill-<version>.zip`, and attach it to
a release tagged `skill-v<version>` at the run's commit.

## License

MIT
