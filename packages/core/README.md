# @vestlang/core

The reference compiler for the vestlang **canonical interchange** — the
Open Cap Table Coalition aligned schema for expressing a vesting schedule as
storable data.

Given a canonical schedule template and its runtime inputs (start anchor, share
count, fired events), core compiles it, validates its structure, and reports
whether it allocates more than, less than or exactly the whole grant. It is the
piece that makes a canonical template _interoperable_: without an agreed
compiler, two systems reading the same template can disagree on rounding,
day-of-month, cliff, and re-anchoring.

```bash
npm install @vestlang/core
```

Ships both ESM and CommonJS, so it works under `import` and `require` alike.

## Looking for the DSL?

Most users want [`@vestlang/vestlang`](https://www.npmjs.com/package/@vestlang/vestlang) —
the batteries-included entry point. It layers the vesting DSL (combinators like
`LATER OF` / `EARLIER OF`, event gates, contingent starts) and the evaluator on
top of this compiler, and re-exports core as `core`. Reach for `@vestlang/core`
directly when you only need the canonical compiler, without the DSL front-end.

## Terms

- **OCF** is the Open Cap Format, the Open Cap Table Coalition's data standard for
  cap tables. Core uses its types, from the package `@open-captable/ocf-types`.
- A **template** is an OCF `VESTING_TERMS` object (`OCFVestingTermsV2`). It lists
  statements and holds nothing about any particular grant.
- A **statement** covers one share of the grant, its `percentage`, written as a
  decimal string with at most ten decimal places. It has a `schedule` (a number of
  installments at a fixed period, with an optional cliff), an `event_condition` (the
  id of an event the shares wait for), or both. One with only an `event_condition`
  is a **milestone**.
- Statements form a **chain** in the order of their `order` field. The first starts on
  the vesting start date, and each later one starts where the schedule before it ended.
- The **runtime** is what a template needs to know about one grant besides its share
  count: the vesting start date, the grant date, and the events that have happened.

The examples import `OCFVestingTermsV2` to annotate their templates. Installing core
brings in `@open-captable/ocf-types`, but add it to your own dependencies if you
import from it. The annotation is optional in JavaScript.

## Compiling a template

```ts
import assert from "node:assert/strict";
import type { OCFVestingTermsV2 } from "@open-captable/ocf-types";
import { compile, compileWithProvenance } from "@vestlang/core";

// 80% vests quarterly over a year, half of it at a six-month cliff.
// The other 20% vests on an IPO.
const template: OCFVestingTermsV2 = {
  object_type: "VESTING_TERMS",
  id: "quarterly-plus-ipo",
  statements: [
    {
      order: 1,
      percentage: "0.8",
      schedule: {
        occurrences: 4,
        period: 3,
        period_type: "MONTHS",
        cliff: { length: 6, period_type: "MONTHS", percentage: "0.5" },
      },
    },
    { order: 2, percentage: "0.2", event_condition: { event_id: "ipo" } },
  ],
};

// The IPO hasn't happened, so its 200 shares are not in the result.
assert.deepEqual(compile(template, 1000, { startDate: "2025-01-01" }), [
  { date: "2025-07-01", amount: "400" },
  { date: "2025-10-01", amount: "200" },
  { date: "2026-01-01", amount: "200" },
]);

const { installments, contributions } = compileWithProvenance(template, 1000, {
  startDate: "2025-01-01",
  eventFirings: [{ event_id: "ipo", date: "2026-03-15" }],
});

assert.deepEqual(installments, [
  { date: "2025-07-01", amount: 400 },
  { date: "2025-10-01", amount: 200 },
  { date: "2026-01-01", amount: 200 },
  { date: "2026-03-15", amount: 200 },
]);
assert.deepEqual(contributions.at(-1), {
  date: "2026-03-15",
  scheduledDate: "2026-03-15",
  statementOrder: 2,
  occurrence: 0,
  amount: 200,
});
```

### `compile`

`compile(template, totalShares, runtime)` returns the vesting schedule as a list of OCF
`OCFVesting` objects in date order, each a `date` and an `amount`. The amount is a
whole number of shares written as a string.

- **Rounding.** Each amount is the running total of shares vested, rounded down, less
  what has already vested. When the percentages add up to exactly 1 and nothing is
  waiting on an event, the amounts add up to `totalShares`. An installment that rounds
  to zero shares is left out.
- **Cliffs.** Nothing vests before the cliff date. The cliff's own `percentage` of the
  statement vests on that date, and the rest is spread evenly over the installments
  after it.
- **Events.** A statement with an `event_condition` contributes nothing until the
  runtime lists that event. After that, the installments due by the event date vest
  together on it, and later ones keep their dates. If the statement also has a cliff,
  the later of the event date and the cliff date is used, and the cliff's `percentage`
  is not. Without a cliff, an event that happened on or before the statement's start holds
  nothing back; a milestone then vests on its start date.
- **Grant date.** If the runtime has a `grantDate`, shares scheduled before it are
  combined into one installment on it. Installments are not otherwise merged, so two
  statements that vest on the same day can give two entries with that date.

It throws if:

- `totalShares` is not a non-negative safe integer;
- `validateVestingScheduleTemplate` or `validateVestingRuntime` would report an error;
- a cliff on a statement with no `event_condition` releases less than 100% of the
  statement and no installment falls after it to carry the rest;
- a cliff on a statement with no `event_condition` falls before the statement's start,
  which a zero-length cliff can do when `vesting_day_of_month` moves it to an earlier day;
- a date would fall after the year 9999, or the shares vested would exceed
  `Number.MAX_SAFE_INTEGER`.

It does **not** check that the statements fit the grant. A template that allocates more
than 100% compiles without a warning to more than `totalShares`; see
[Checking a template](#checking-a-template).

### `compileWithProvenance`

`compileWithProvenance(template, totalShares, runtime)` does the same calculation and
returns two lists. `installments` is what `compile` returns, with amounts as numbers.
`contributions` breaks the same shares down by the statement they came from. It throws
in the same cases as `compile`.

### `CompiledWithProvenance`

The result of `compileWithProvenance`: `installments` and `contributions`. The amounts in
the two lists have the same total.

### `CompiledInstallment`

One entry of `installments`: a `date` and an `amount`, a whole number of shares.

### `CompiledContribution`

One entry of `contributions`: the shares one statement vests at one point in its
schedule. Contributions are never merged. The fields are:

- `date`: when the shares vest;
- `scheduledDate`: the same date before the grant date is taken into account, so it is
  earlier than `date` for shares moved onto the grant date;
- `statementOrder`: the `order` of the statement;
- `occurrence`: which installment of the statement this is, counting from 1, or 0 for
  the shares released together at a cliff or by an event;
- `amount`: a whole number of shares.

### `VestingRuntime`

The runtime that `compile` takes: the fields of `RuntimeBase`, plus an optional
`eventFirings` list of the events that have happened.

### `RuntimeBase`

The part of the runtime that doesn't depend on events: `startDate`, the vesting start,
and `grantDate`. Both are optional in the type, but every template needs a `startDate`
to compile. Dates are `YYYY-MM-DD` strings.

### `EventFiring`

One event that has happened: its `event_id`, matching the id in a statement's
`event_condition`, and its `date`.

### `OCFVestingStatement`

One statement of a template: either OCF's scheduled statement, which has a `schedule`
and may have an `event_condition`, or its milestone statement, which has only an
`event_condition`. OCF defines both but has no name for the two together.

## Checking a template

Two questions are separate: whether a template is well formed, and whether its statements
fit the grant. `compile` checks only the first.

```ts
import assert from "node:assert/strict";
import type { OCFVestingTermsV2 } from "@open-captable/ocf-types";
import {
  compile,
  templateAllocation,
  validateTemplateAllocatable,
} from "@vestlang/core";

// Two statements of 75% each allocate 150% of the grant.
const template: OCFVestingTermsV2 = {
  object_type: "VESTING_TERMS",
  id: "too-much",
  statements: [
    {
      order: 1,
      percentage: "0.75",
      schedule: { occurrences: 1, period: 1, period_type: "YEARS" },
    },
    {
      order: 2,
      percentage: "0.75",
      schedule: { occurrences: 1, period: 1, period_type: "YEARS" },
    },
  ],
};

// It compiles without an error, and vests 1,500 shares of a 1,000-share grant.
assert.deepEqual(compile(template, 1000, { startDate: "2025-01-01" }), [
  { date: "2026-01-01", amount: "750" },
  { date: "2027-01-01", amount: "750" },
]);

// These two report the problem.
assert.deepEqual(templateAllocation(template), {
  total: "1.5",
  status: "over",
});
assert.equal(validateTemplateAllocatable(template).valid, false);
```

```ts
import assert from "node:assert/strict";
import type { OCFVestingTermsV2 } from "@open-captable/ocf-types";
import { validateVestingScheduleTemplate } from "@vestlang/core";

const template: OCFVestingTermsV2 = {
  object_type: "VESTING_TERMS",
  id: "no-installments",
  statements: [
    {
      order: 1,
      percentage: "1",
      schedule: { occurrences: 0, period: 1, period_type: "MONTHS" },
    },
  ],
};

assert.deepEqual(validateVestingScheduleTemplate(template), {
  structurallyValid: false,
  errors: [
    {
      path: "statements[0].schedule.occurrences",
      message: "must be an integer >= 1",
    },
  ],
  allocation: "not-checked",
});
```

### `validateTemplateAllocatable`

`validateTemplateAllocatable(template)` checks both questions. `valid` is true when the
template is well formed and allocates no more than 100% of the grant. Allocating less is
allowed. Problems with the template are returned, not thrown.

A valid result doesn't rule out every error from `compile`. The runtime is not checked.
Neither is whether a cliff falls before its statement's start, or whether an installment
falls after a cliff to carry what the cliff leaves.

### `AllocatableValidationResult`

The result of `validateTemplateAllocatable`. It always has `structurallyValid` and
`valid`. A malformed template also has `errors`; a well-formed one has `allocation`
instead.

### `validateVestingScheduleTemplate`

`validateVestingScheduleTemplate(template)` checks only that the template is well formed:
the fields and their values are right, no field is unrecognized, no two statements share
an `order`, and the statements come to at most 10,000 installments in total. Problems are
returned, not thrown. The last two checks run only once every field is right, so fixing
one set of errors can reveal another.

### `StructuralValidationResult`

The result of `validateVestingScheduleTemplate`: `structurallyValid`, `errors`, and
`allocation`, which is always `"not-checked"`. There is no field named `valid`, so that a
well-formed template isn't mistaken for one that fits the grant.

### `templateAllocation`

`templateAllocation(template)` adds up the statements' percentages exactly and compares
the total with 1. A cliff's percentage is a share of its own statement, so it isn't
counted. Three statements of `"0.3333333333"` total `"0.9999999999"`, which is `"under"`.

It expects a well-formed template and throws on a percentage that is negative or isn't a
decimal string of at most ten places. Use `validateTemplateAllocatable` on a template that
hasn't been checked.

### `TemplateAllocation`

The result of `templateAllocation`: `total`, a decimal string, and `status`, which is
`"over"`, `"under"` or `"exact"`.

### `ValidationError`

One problem found by a validator: `path`, where it is, such as
`statements[0].schedule.occurrences`, and `message`, what is wrong.

## Checking a runtime

```ts
import assert from "node:assert/strict";
import type { OCFVestingTermsV2 } from "@open-captable/ocf-types";
import { validateVestingRuntime } from "@vestlang/core";

const template: OCFVestingTermsV2 = {
  object_type: "VESTING_TERMS",
  id: "one-year",
  statements: [
    {
      order: 1,
      percentage: "1",
      schedule: { occurrences: 12, period: 1, period_type: "MONTHS" },
    },
  ],
};

// February has no 31st.
assert.deepEqual(validateVestingRuntime({ startDate: "2025-02-31" }, template), {
  valid: false,
  errors: [
    {
      path: "startDate",
      message: "must be a real calendar date (YYYY-MM-DD)",
    },
  ],
});
assert.equal(
  validateVestingRuntime({ startDate: "2025-02-28" }, template).valid,
  true,
);
```

### `validateVestingRuntime`

`validateVestingRuntime(runtime, template)` checks that a template with statements has a
`startDate`, that every date given is a real calendar date, and that no event is listed
twice. It returns the problems it finds in `errors`. An event the template waits for but
the runtime doesn't list is not an error, and neither is a listed event the template
doesn't mention.

### `RuntimeValidationResult`

The result of `validateVestingRuntime`: `valid` and `errors`.

## A vesting start that waits on an event

Vesting sometimes starts on an event that hasn't happened yet, so there is no start date
to store. A reserved date stands in for it until there is one.

```ts
import assert from "node:assert/strict";
import type { OCFVestingTermsV2 } from "@open-captable/ocf-types";
import {
  CONTINGENT_START_SENTINEL,
  compile,
  isContingentStartSentinel,
} from "@vestlang/core";

const template: OCFVestingTermsV2 = {
  object_type: "VESTING_TERMS",
  id: "one-year",
  statements: [
    {
      order: 1,
      percentage: "1",
      schedule: { occurrences: 12, period: 1, period_type: "MONTHS" },
    },
  ],
};

assert.deepEqual(
  compile(template, 1200, { startDate: CONTINGENT_START_SENTINEL }),
  [],
);
assert.equal(isContingentStartSentinel("9999-12-31"), true);
assert.equal(isContingentStartSentinel("2025-01-01"), false);
```

### `CONTINGENT_START_SENTINEL`

The reserved date, `"9999-12-31"`. A runtime with this `startDate` is valid and compiles
to an empty schedule. `validateVestingRuntime` rejects it as a grant date or an event
date. Core doesn't record which event the start waits on, or replace the date when the
event happens; the caller does both.

### `isContingentStartSentinel`

`isContingentStartSentinel(date)` returns true when `date` is the reserved date. The
reserved date is also a real calendar date, so an ordinary date check accepts it. Use this
to refuse it where someone enters a date.

## Where each statement starts

```ts
import assert from "node:assert/strict";
import { statementAnchors, type OCFVestingStatement } from "@vestlang/core";

// Six monthly installments, then two quarterly ones.
const statements: OCFVestingStatement[] = [
  {
    order: 1,
    percentage: "0.5",
    schedule: { occurrences: 6, period: 1, period_type: "MONTHS" },
  },
  {
    order: 2,
    percentage: "0.5",
    schedule: { occurrences: 2, period: 3, period_type: "MONTHS" },
  },
];

const anchors = statementAnchors(statements, "2025-01-01");
assert.deepEqual(
  anchors.map(({ statement, anchor }) => [statement.order, anchor]),
  [
    [1, "2025-01-01"],
    [2, "2025-07-01"],
  ],
);
```

### `statementAnchors`

`statementAnchors(statements, startDate)` returns the date each statement starts from, in
`order`. The first starts on `startDate`, and each later one starts where the schedule
before it ended. A milestone takes up no time, and a statement waiting on an event takes up
its usual time. `startDate` must be a real date, not `CONTINGENT_START_SENTINEL`; the
function doesn't check its inputs.

### `StatementAnchor`

One entry of that list: the `statement`, its start date `anchor`, and `dom`, the rule for
which day of the month its dates land on. `dom` is the schedule's `vesting_day_of_month`.
It is undefined when the schedule leaves that out, when the schedule counts in days, and
for a milestone; undefined means the default, `VESTING_START_DAY`.

## License

MIT
