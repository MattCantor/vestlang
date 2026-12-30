---
title: Evaluation
sidebar_position: 4
---

Evaluation resolves a vesting program against runtime — the grant date, the share count, and which events have fired — and produces an **`EvaluatedSchedule`**: dated, integer-allocated installments and **two verdicts**, side by side.

Two verdicts, because "what could a cap-table system store for this schedule" and "what does it work out to given the events we currently know" are different questions with different answers:

- **`storable`** — what a record keeper could hold for this schedule, asked _without looking at which events have fired_. Because it ignores firings, a later event can never change it — so it's the answer that's safe to persist.
- **`resolvesTo`** — what the schedule works out to _given the events currently known_, taken as the whole world. It reads firings, so it moves as events arrive.

```ts
interface EvaluatedSchedule {
  storable: StorableVerdict; // storable floor — never reads firings
  resolvesTo: ClosedWorldVerdict; // resolves-to — closed-world, reads events
  absenceAssumptions: AbsenceAssumption[]; // events the resolves-to reading leans on
  findings: Finding[]; // schedule advisories — allocation (over / under), precision (a stored percentage too coarse to allocate exactly, on a cliff or a whole statement), and event-id case near-misses
}
```

Each verdict is a `status` plus the payload that status carries (installments, a `reason`, `blockers`). The MCP server and the skill runner flatten all of this into a `ScheduleView` — the two verdicts, the installments, the blockers, and three [read-flags](#read-flags).

## The two verdicts

|                     | **Storable**                              | **Resolves to**                                       |
| :------------------ | :---------------------------------------- | :---------------------------------------------------- |
| Question            | what can a record keeper store?           | what does it resolve to, given known events?          |
| Reads firing dates? | never — firing-invariant                  | yes                                                   |
| `status` values     | `template` / `events-only` / `unrepresentable` / `impossible` | `template` / `events-only` / `unresolved` / `impossible` |
| Role                | the stored floor                          | the analysis overlay                                  |

The values they share mean the same thing in both lenses:

- **`template`** — fits canonical's one-template shape, so the spec is preserved exactly.
- **`events-only`** — resolves to concrete dated amounts that can't be one template (carries a `reason`); the facts survive, the single-template intent doesn't.
- **`impossible`** — a contradiction no assignment of events could ever satisfy.

They differ only on the pending case, because they're asking different things:

- **`unresolved`** is **resolves-to-only** — the closed-world "can't be materialized yet" (typically a cliff that needs a firing date to place its lump). The storable lens never consults firings, so it has no pending state of its own.
- **`unrepresentable`** is **storable-only** — there's no storable shape at all, not even as bare events. Three causes remain today: an **impossible component beside a live portion** (a statically-impossible component — a start that contradicts itself, true regardless of firings — coexisting with a still-pending portion; the impossibility leads, since it can never be stored no matter what fires), a **cross-unit deferred cliff** (a cliff whose duration is in a different unit than the grid, so it can't be placed until a firing is known), and a **`THEN` tail behind an unfired start** (a chained segment that just can't be dated yet). An event-anchored cliff is **not** one of them anymore — it stores as a `template`, a time `cliff` plus an `event_condition` (see the [divergence example](#when-the-two-diverge) below). The storable lens never consults firings, so it has no pending state of its own.

### When the two diverge

Keeping both is the whole point — the same schedule can land differently in each lens:

- A **gated start** `VEST FROM DATE 2025-01-01 BEFORE EVENT ipo` is a storable **`template`** (the gate's definition rides across as a synthetic event). But if `ipo` is already on record at `2024-06-01` — before the 2025 start it was meant to precede — the resolves-to verdict is **`impossible`**. Storable floor: `template`; this-world reading: `impossible`.
- An **event-anchored cliff** `VEST OVER 48 months EVERY 1 month CLIFF EVENT ipo` stores as a **`template`** — a time `cliff` (a zero-length hold) plus an `event_condition` carrying the `ipo` gate — and with `ipo` unfired it _resolves to_ **`template`** as well. The two verdicts agree here; what moves is the projection: it's a pending template (`representable: true`, `pending: true`), its grid emitted symbolically with each installment held under the `ipo` gate, and the dated stream stays empty until `ipo` is recorded.

### Read-flags

The flattened `ScheduleView` derives three booleans, each from a different source — read each from its own flag, not from a `status`:

- **`representable`** — from the **storable** verdict: can a record keeper hold this at all?
- **`pending`** — from the **blockers**: are witnesses (unfired events) still missing? A storable `template` can be pending — its projection stays empty until the event arrives.
- **`valid`** — from the **findings**: is at most 100% of the grant allocated? This is about what was written, independent of either verdict and of which events fired.

:::note
`representable` and "fully projected" are separate axes. An event-anchored start that hasn't fired is a perfectly storable `template` whose projection is empty for now — `representable: true`, `pending: true`. Always read pending from `pending` / `blockers`, never from a `status`.
:::

## Absence assumptions

The resolves-to reading treats "no firing on record" as "hasn't happened." So the resolves-to verdict can quietly lean on an event _staying_ absent — and if that event is later recorded (even backdated), the answer changes. `absenceAssumptions` discloses every such dependency:

```ts
interface AbsenceAssumption {
  eventId: string;
  through: OCFDate; // the boundary the event is assumed to have stayed absent against
  direction: "before" | "after"; // which side of `through` a dangerous firing falls
  inclusive: boolean; // whether the boundary day itself is in the dangerous window
  consequence: "grid-shift" | "flips-to-impossible"; // what that firing would do
}
```

The claim is direction-aware, because the firing that would move the result lands on one _side_ of the boundary. `VEST FROM DATE 2025-01-01 BEFORE EVENT ipo` (ipo unfired) holds iff `ipo` lands on or after `2025-01-01`, so the dangerous firing is `ipo` _before_ that date — it discloses `{ eventId: "ipo", through: "2025-01-01", direction: "before", inclusive: false, consequence: "flips-to-impossible" }` (a firing exactly on the boundary keeps the gate valid, so the boundary day is excluded; it's a gate, so a dangerous firing kills the grant — `flips-to-impossible`). Flip the gate to `AFTER` and the dangerous side flips with it: `VEST FROM DATE 2025-01-01 AFTER EVENT ipo` discloses `direction: "after"` — a firing of `ipo` _after_ `2025-01-01` is what flips it to `impossible`. `STRICTLY` makes the boundary day dangerous (`inclusive: true`); a gated-event offset folds into the boundary (`... BEFORE EVENT ipo - 6 months` discloses `through: 2025-07-01`, the date a _raw_ `ipo` firing flips at). The list is a watch-list of the firings (including backdated ones) that would move the result, each pointing at the side to re-check; a date-only or fully-fired schedule discloses none.

`consequence` says how much is at stake when that firing lands — a distinction `direction` can't carry, because a gate and a selector can guard the same side. A gate (`BEFORE`/`AFTER EVENT`) firing on the dangerous side leaves the gate unsatisfiable, so the grant **`flips-to-impossible`** (a dead grant). A selector (EARLIER/LATER OF) firing only re-anchors the start, so it's a **`grid-shift`** — still a valid schedule, just moved. So `VEST FROM DATE 2025-01-01 AFTER EVENT ipo` (gate) and `VEST FROM LATER OF (DATE 2025-01-01, EVENT ipo)` (selector) disclose the same `{direction: "after", inclusive: false}` but opposite `consequence`, and the rendered message reflects it ("... would void the grant" vs "... would shift the schedule").

A bare `VEST FROM EVENT ipo` — no `BEFORE`/`AFTER` date to measure against — is simply pending. It has no _dated_ assumption, so it discloses nothing and surfaces only as a blocker.

## Gate provisos (`BEFORE` / `AFTER`)

A `BEFORE`/`AFTER` proviso — "vest from X, so long as it lands before/after Y" — compares two dates. You can only decide it against dates you actually know:

- **Two known dates** (a literal date, or an event already on record) — compared directly; the proviso holds or it doesn't, and the answer never drifts with the clock.
- **An unfired event on either side** — _pending_, never silently satisfied or impossible. An unrecorded event can still be entered later with any effective date — even one backdated across the comparison — so neither answer is safe to commit. (One exception: being `AFTER` an event the schedule has established can _never_ occur is impossible — you can't be after something that never happens.)

So **`impossible` is reserved for a structural contradiction** — a date forced before a strictly earlier date — not for "an event hasn't fired yet":

- `VEST FROM DATE 2025-06-01 BEFORE DATE 2025-01-01` → **`impossible`** (June can't precede January).
- `VEST FROM EVENT milestone BEFORE DATE 2025-01-01`, `milestone` unfired → **pending**, even long past that date — the milestone could still be recorded with an earlier effective date. (It discloses an absence assumption on `milestone` at boundary `2025-01-01`, direction `after`: here the unfired side is the gate's _subject_, so the dangerous firing is `milestone` landing _after_ the date.)

## The evaluator

For each statement the evaluator:

1. Resolves the **vesting start** (a concrete date, or symbolic if it waits on an event).
2. Builds the periodic **installment dates** (concrete or symbolic).
3. Accrues any installments scheduled before the grant date onto the grant date (see [below](#vesting-start-before-grant-date)).
4. Applies an explicit **`CLIFF`** if present (including partial knowledge for `LATER OF` cliffs, [below](#partial-knowledge-for-later-of)).
5. **Allocates** the amount across installments (cumulative round-down by default, exact-rational so the rounded shares telescope to the grant exactly).

A whole multi-statement program then collapses to **one** `EvaluatedSchedule` — never a fan-out — which is **classified** into the two verdicts and carries the merged installments and a single allocation finding if the amounts don't sum to the grant.

**Allocation is exact.** Amounts are split by cumulative round-down in exact rational arithmetic, so the rounded integers telescope to the grant with no drift. For example `100 VEST OVER 3 months EVERY 1 month` over 100 shares vests `33, 33, 34` — each tranche is `floor(100 × i/3) − vestedSoFar` — summing to exactly 100.

Because each tranche floors the running cumulative, an installment that the schedule allocates **0 shares** is dropped — it isn't emitted as a tranche. This only bites at small quantities, where a lump that would carry a few shares at a larger grant rounds away entirely: a pre-grant accrued catch-up or a cliff lump can land on 0 and simply not appear. Shares still conserve — the count that didn't land on the elided installment stays in the pool and surfaces on a later one. For instance `VEST OVER 48 months EVERY 1 month CLIFF 12 months` over 7 shares puts `floor(7 × 12/48) = 1` on the cliff (not the naive `1.75`), and the full grid still sums to 7.

**Stored percentages on very large grants.** A `template` stores each statement's percentage to ten decimal places. On a grant of billions of shares or more, a statement whose share of the grant has no exact ten-place decimal, such as `1/3`, can get a different whole number of shares than its fraction would give. When the resolves-to verdict is a `template`, each affected statement gets a `stored-percentage-rounding` warning with both counts: `shares`, what the statement gets, and `exactShares`, what its exact fraction would give. For example, `1/3 VEST` on a grant of 1,000,000,000,000 shares gets 333,333,333,400 rather than 333,333,333,333. The schedule is still valid. A program whose `storable` verdict is a `template` but whose resolves-to verdict isn't gets no such warning, even though its stored percentages are rounded the same way.

## Evaluation context

```ts
{
  grantDate: OCFDate,                          // the grant-date anchor (its own field)
  events: Record<string, OCFDate | undefined>, // genuine named events (e.g. ipo)
  grantQuantity: number,
  asOf: OCFDate,
  vesting_day_of_month?: VestingDayOfMonth,     // default VESTING_START_DAY
}
```

- **`grantDate`** — the grant-date anchor, a top-level field (not an entry in `events`). When the vesting start resolves, it's overlaid as `vestingStart` so a cliff can refer to it.
- **`events`** — the genuine named events the DSL references (e.g. `ipo`). A name absent from the map is treated as unfired, not as never-occurring.
- **`grantQuantity`** — the share count the amounts allocate against.
- **`asOf`** — the clock a scenario is read against; the MCP server and the skill runner default it to today. It's used to partition installments into vested / not-yet-vested ([`vestlang_evaluate_as_of`](./common_queries.md)); it does **not** decide whether a date is _known_ — a guaranteed-future literal date resolves like any other.
- **`vesting_day_of_month`** — an optional OCF convention field, one of the four `OCFVestingDayOfMonthPolicy` values (`VESTING_START_DAY` [default], `FIRST_DAY_OF_MONTH`, `LAST_DAY_OF_MONTH`, `VESTING_START_DAY_MINUS_ONE`); there are no numeric day-of-month values. It reaches some schedules and not others: see [What the day-of-month policy applies to](#what-the-day-of-month-policy-applies-to). Allocation is always cumulative round-down — the interchange has no allocation field.

All dates are `OCFDate` — an ISO `YYYY-MM-DD` string.

### What the day-of-month policy applies to

The policy decides which day of the month installments land on when a schedule steps in months or years. A cliff counted in months from the vesting start, as in `CLIFF 2 months`, follows it too on such a schedule.

It has no effect on:

- a schedule that steps in days, or that schedule's cliff, even when the cliff is counted in months;
- a statement with no `OVER`/`EVERY`, which vests in a single lump, or that statement's cliff;
- an offset added to a start, a date or an event, such as `FROM … + 2 months` or `CLIFF EVENT ipo + 2 months`.

In those cases a month count keeps the day it started from, or the month's last day when the month is too short. Each statement in a chain is judged by its own schedule.

So programs that look alike can land on different days. With 400 shares and a start of 2025-01-15:

| Program | Default | LAST_DAY_OF_MONTH |
|---|---|---|
| `VEST FROM DATE 2025-01-15 + 2 months` | 2025-03-15 | 2025-03-15 |
| `VEST FROM DATE 2025-01-15 CLIFF 2 months` | 2025-03-15 | 2025-03-15 |
| `VEST FROM DATE 2025-01-15 OVER 2 months EVERY 2 months` | 2025-03-15 | 2025-03-31 |
| `VEST FROM DATE 2025-01-15 OVER 120 days EVERY 30 days CLIFF 2 months` | cliff 2025-03-15 | cliff 2025-03-15 |
| `VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF 2 months` | cliff 2025-03-15 | cliff 2025-03-31 |

The first three each vest everything at once. To put a single lump on a policy day, write it as a one-step monthly schedule, as in the third row.

## Worked verdicts

### `template`

A statement (or `THEN` chain) that resolves to a single canonical schedule. `100 VEST OVER 48 months EVERY 12 months`, grant date 2025-01-01:

| Amount | Date       | State    |
| ------ | ---------- | -------- |
| 25     | 2026-01-01 | RESOLVED |
| 25     | 2027-01-01 | RESOLVED |
| 25     | 2028-01-01 | RESOLVED |
| 25     | 2029-01-01 | RESOLVED |

Both verdicts `template`. `sourceMap` (carried on a `template`) records the DSL behind any synthetic event the lowering had to mint — e.g. when a gated or `EARLIER OF (…)` start is externalized as a single event; it's `{}` for plain schedules.

### `events-only`

Two absolute-date grids that interleave into a stream with no single-template form keep the dated facts and report why. `0.5 VEST FROM DATE 2024-01-01 OVER 4 months EVERY 1 month PLUS 0.5 VEST FROM DATE 2024-01-15 OVER 4 months EVERY 1 month`, 800 shares — one grid on the 1st, one on the 15th:

| Amount | Date                          | State    |
| ------ | ----------------------------- | -------- |
| 100    | 2024-02-01                    | RESOLVED |
| 100    | 2024-02-15                    | RESOLVED |
| …      | … _(6 more, alternating)_     | …        |

Both verdicts `events-only` — _reason: "Two independent absolute-date vesting grids on one grant."_ (Two independent `DATE` grids are purely date-anchored, so they're `events-only` in both lenses.)

### `template` (pending)

A cliff gated on an event still stores as one template — a time `cliff` plus the event gate as an `event_condition`. `100 VEST OVER 48 months EVERY 3 months CLIFF LATER OF (+12 months, EVENT milestone)`, grant 2025-01-01 over 100 shares, `milestone` unfired:

- **storable: `template`** — the schedule is storable as written; the event hold lives in `event_condition`.
- **resolvesTo: `template`** — but `pending: true`, because `milestone` hasn't fired (blocker `EVENT_NOT_YET_OCCURRED`).

The installments are emitted symbolically until `milestone` fires (see [Partial knowledge](#partial-knowledge-for-later-of)). The `LATER OF` floor — nothing can vest before the 12-month mark — holds when the schedule is realized. The unfired symbolic dates keep their honest grid positions (so the first row's `date` reads `2025-04-01`), and each one _also_ discloses that floor as `floor: 2026-01-01` — the earliest it could land. The cadence date and the floor are both machine-readable, neither pretending to be the unknown true vesting date.

### `impossible`

A structural contradiction — no assignment of events can satisfy it. `VEST FROM DATE 2025-06-01 BEFORE DATE 2025-01-01` (a June start required to precede January):

| Amount | State      | Unresolved                           |
| ------ | ---------- | ------------------------------------ |
| 100    | IMPOSSIBLE | `DATE 2025-06-01 BEFORE DATE 2025-01-01` |

Both verdicts `impossible`. Note that an unfired _event_ in a gate is **not** impossible — see [Gate provisos](#gate-provisos-before--after).

### Template recovery

`events-only` is a verdict about _authored structure_, not the realized numbers. When two overlapping grids actually project a stream with a single-template form, the default program evaluation — `evaluateProgramWithRecovery` and the MCP `vestlang_evaluate` tool — re-infers that template and, when it reproduces the projection exactly, publishes `template` with a `recovered` note instead.

`0.5 VEST FROM DATE 2025-01-01 OVER 12 months EVERY 12 months PLUS 0.5 VEST FROM DATE 2025-07-01 OVER 12 months EVERY 12 months`, 100 shares — the two grids are really one 6-month cadence:

| Amount | Date       | State    |
| ------ | ---------- | -------- |
| 50     | 2026-01-01 | RESOLVED |
| 50     | 2026-07-01 | RESOLVED |

Both verdicts `template`, carrying `recovered: { from: "events-only", dsl: "100 VEST FROM DATE 2025-07-01 OVER 12 months EVERY 6 months", … }`. Without recovery, the raw classification is still `events-only`; recovery only fires when the inferred template reproduces the projection exactly, and only for firing-invariant programs (no event anchors), so contingent schedules are never collapsed into a snapshot of one firing.

### Verifying against observations

Evaluation also underwrites a read that runs it in reverse for confirmation: the `vestlang_verify_observations` tool grades a proposed schedule against dated evidence — balance snapshots and exact tranches — measuring each figure's gap from the schedule's own prediction as a percent of the grant. Pending and impossible shares (this section's `unresolved` and IMPOSSIBLE amounts) read as unvested from that reporting view, so a schedule still waiting on an unfired gate verifies with those shares disclosed rather than refused.

## Installment states

Each installment carries its own `state`, separate from the schedule-level verdicts.

### Resolved

```ts
{ amount: number, date: OCFDate, meta: { state: "RESOLVED" } }
```

### Unresolved

An installment whose date can't be fixed yet has no `date`; instead `meta` carries a **symbolic date** and the unresolved DSL fragment, and the schedule's `blockers` name what's missing. (An unfired-event _start_ no longer produces these — it lowers to a pending `template` whose projection is simply empty; symbolic installments appear when part of a known grid still waits on a firing, like the `LATER OF` cliff above.)

```ts
{ amount: number, meta: { state: "UNRESOLVED", symbolicDate: SymbolicDate, unresolved: string } }
```

A **symbolic date** takes one of three forms:

```ts
{ type: "UNRESOLVED_VESTING_START" }                           // the start itself is unknown
{ type: "START_PLUS", unit: "DAYS" | "MONTHS", steps: number } // a known offset from an unknown start
{ type: "UNRESOLVED_CLIFF", date: OCFDate, floor?: OCFDate }   // grid date known, cliff gate unfired
```

On `UNRESOLVED_CLIFF`, `date` is the cadence (grid) position — the tranche's spot in the accrual breakdown, not a claim it can vest then. `floor` (optional) is the earliest it could actually land: the resolved time-arm date of a `LATER OF` cliff, below which nothing can release. It's present only when a `LATER OF` time arm has resolved; a bare `CLIFF EVENT e` has no time arm, so it carries no floor and the key is omitted (see [Partial knowledge](#partial-knowledge-for-later-of)).

The **`unresolved` blockers**:

```ts
type UnresolvedBlocker =
  | {
      type: "EVENT_NOT_YET_OCCURRED";
      event: string;
      boundary?: {
        through: OCFDate;
        direction: "before" | "after";
        inclusive: boolean;
        consequence: "grid-shift" | "flips-to-impossible";
      };
    }
  | { type: "UNRESOLVED_SELECTOR"; selector: "EARLIER_OF" | "LATER_OF"; blockers: Blocker[] }
  | { type: "UNRESOLVED_CONDITION"; condition: Omit<VestingNode, "type"> };
```

`boundary` on `EVENT_NOT_YET_OCCURRED` is the date the event was measured against, together with the relation that date guards against — `through` (a gate's date, or the date a `LATER OF` settled on) plus `direction`/`inclusive`/`consequence`. The four travel as one sub-object: present together when the event was checked against a known date (it's the boundary the schedule's [absence assumptions](#absence-assumptions) report), absent entirely for a bare wait with no date to compare against.

### Impossible

A condition that can never be satisfied — no event assignment resolves it. For `VEST FROM DATE 2025-06-01 BEFORE DATE 2025-01-01`:

```ts
{ amount: number, meta: { state: "IMPOSSIBLE", unresolved: string } }
```

Blocker (the `condition` is the offending node, minus its `type`):

```json
{
  "type": "IMPOSSIBLE_CONDITION",
  "condition": {
    "base": { "type": "DATE", "value": "2025-06-01" },
    "offsets": [],
    "condition": {
      "type": "ATOM",
      "constraint": {
        "type": "BEFORE",
        "base": { "type": "NODE", "base": { "type": "DATE", "value": "2025-01-01" }, "offsets": [] },
        "strict": false
      }
    }
  }
}
```

```ts
type ImpossibleBlocker =
  | { type: "IMPOSSIBLE_SELECTOR"; selector: "EARLIER_OF" | "LATER_OF"; blockers: ImpossibleBlocker[] }
  | { type: "IMPOSSIBLE_CONDITION"; condition: Omit<VestingNode, "type"> };
```

## Special cases

### Partial knowledge for `LATER OF`

When a `LATER OF` selector has some but not all items resolved, the resolved items still constrain the result. Consider a 4-year quarterly schedule whose cliff is the _later_ of 12 months and a milestone, granted 2025-01-01 over 100 shares:

```vest
100 VEST
  OVER 48 months EVERY 3 months
  CLIFF LATER OF (+12 months, EVENT milestone)
```

With `milestone` unfired the cliff date is unknown — but a `LATER OF` can only push the cliff _later_ than the 12-month floor, so the resolved floor still constrains the outcome: when the schedule is realized, nothing vests before that 12-month mark. The schedule stores and resolves as a `template`, with `milestone` outstanding (`pending: true`). Every installment is emitted symbolically, blocked on `EVENT milestone`, and each one **discloses the floor** — the `2026-01-01` lower bound — alongside its honest cadence date:

| Amount | Symbolic date                                                  | State      | Unresolved     |
| ------ | -------------------------------------------------------------- | ---------- | -------------- |
| 6      | `{ type: UNRESOLVED_CLIFF, date: 2025-04-01, floor: 2026-01-01 }` | UNRESOLVED | EVENT milestone |
| 6      | `{ type: UNRESOLVED_CLIFF, date: 2025-07-01, floor: 2026-01-01 }` | UNRESOLVED | EVENT milestone |
| …      | … _(through 2029-01-01, all floor 2026-01-01)_                 | …          | …              |

The `date` keeps its **honest grid position** — the tranche's spot in the accrual breakdown — and is deliberately _not_ lifted to the floor: neither the raw cadence date nor the floor is the true vesting date (that stays unknown until `milestone` fires), so folding the date onto the floor would falsely claim the floor _is_ the date. Disclosing the floor surfaces the one hard fact we have — the earliest anything could land — while leaving the per-cadence breakdown intact. The `floor` is present only because the `LATER OF` has a resolved time arm; a bare `CLIFF EVENT milestone` (no time side) has no known lower bound, so it omits the `floor` key entirely.

### Vesting start before grant date

Awards are often granted with a vesting start that precedes the grant date, to give credit for service already provided. The evaluator accrues every installment before the grant date onto the grant date. A 4-year quarterly schedule starting 2024-01-01, granted 2025-01-01 over 100 shares:

```vest
100 VEST FROM DATE 2024-01-01
  OVER 48 months EVERY 3 months
```

The four 2024 installments accrue and vest together on the grant date:

| Amount | Date                          | State                          |
| ------ | ----------------------------- | ------------------------------ |
| 25     | 2025-01-01                    | RESOLVED _(accrued 2024 catch-up)_ |
| 6      | 2025-04-01                    | RESOLVED                       |
| …      | … _(through 2028-01-01)_      | …                              |

At a small enough quantity the catch-up lump can round to **0** and drop out entirely — the [cumulative round-down](#the-evaluator) elides any 0-share installment. The same schedule over **3** shares — `VEST FROM DATE 2024-01-01 OVER 48 months EVERY 3 months`, granted 2025-01-01 — produces no grant-date tranche at all: the 2024 catch-up floors to 0, and the three shares land later, on `2025-07-01`, `2026-10-01`, and `2028-01-01`. The grant date is silent, but all 3 shares still vest.

The headline folds onto the grant date and reports only that date, so a consumer can't tell a share that _would have_ vested 2024-04-01 from one natively scheduled at grant. The per-clause **breakdown** preserves the difference: a folded grant-date line carries a `scheduled` list — the pre-fold partition of every share it absorbed, each as `{ scheduledDate, amount }`. For the 100-share schedule above the grant-date line is `{ date: 2025-01-01, amount: 25 }` with `scheduled` = `[{ 2024-04-01, 6 }, { 2024-07-01, 6 }, { 2024-10-01, 6 }, { 2025-01-01, 7 }]` — the three pre-grant rows plus the share natively scheduled for the grant date, summing to the line's 25. The list is `present only when at least one tranche was pulled forward onto the grant date`: a wholly on-time or post-grant line omits it, and a row that floored to 0 never appears (no phantom entry). `scheduled` rides the **breakdown only** — the headline `installments`, `evaluate_as_of`, and `vested_between` stay folded and bare, since those answer "what really vested" and the folded shares were not available before the grant. Exposing the scheduled dates on the breakdown lets a consumer apply its own scheduled-date convention without vestlang baking one in.
