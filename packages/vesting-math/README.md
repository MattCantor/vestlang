# @vestlang/vesting-math

The date and share arithmetic behind a vesting schedule. It steps dates by a period, lays
a schedule out as dated fractions of a grant, and turns those fractions into whole shares.

[`@vestlang/core`](../core/README.md) is built on this package. Core reads a complete
vesting template in the Open Cap Format (OCF), the Open Cap Table Coalition's data
standard for cap tables, and compiles it to installments. If you have a template, use core.
This package holds the steps underneath, for code that needs one of them on its own.

It has no notion of a template, and no knowledge of the vestlang language. Its only
dependency is OCF's type definitions.

## How it is distributed

This package is not published to npm on its own. Its code is included in the build of each
published package that uses it: `@vestlang/core`, `@vestlang/vestlang` and
`@vestlang/mcp-server`. There is nothing extra to install for it. Vestlang's internal packages
in this repository also import it directly.

It is ESM only. The examples below run inside this repository, after `pnpm build`.

## Terms

- A **statement** is one part of a vesting schedule: a share of the grant that vests in a
  number of equal installments, one every so many days, months or years.
- The **grid** is the list of dates a statement's installments fall on.
- A **cliff** is a date before which nothing vests. What it releases vests as one lump on
  that date.
- **Pre-grant shares** are shares scheduled before the date the grant was made. They vest
  on the grant date instead.

Dates are `YYYY-MM-DD` strings. Fractions are exact, so no share is lost to
floating-point error.

## For general use

### Stepping dates

```ts
import assert from "node:assert/strict";
import { addPeriod } from "@vestlang/vesting-math";

// February has no 31st, so this lands on the month's last day.
assert.equal(addPeriod("2025-01-31", 1, "MONTHS"), "2025-02-28");

// Stepping on from there, pass the original date to return to the 31st.
assert.equal(
  addPeriod("2025-02-28", 1, "MONTHS", "VESTING_START_DAY", "2025-01-31"),
  "2025-03-31",
);
```

#### `addPeriod`

`addPeriod(start, units, periodType, dayOfMonth?, origin?)` decides which date is `units`
days, months or years after `start`. For months and years, `dayOfMonth` picks the day:

- `VESTING_START_DAY`: the same day of the month as `origin`, which defaults to `start`, or
  the month's last day if the month is too short;
- `VESTING_START_DAY_MINUS_ONE`: the calendar day before that;
- `FIRST_DAY_OF_MONTH` and `LAST_DAY_OF_MONTH`: the first or last day of the month reached.

Steps in days ignore `dayOfMonth` and `origin`. It throws if the result falls outside the
years 0001 to 9999. It doesn't check that `start` is a real date.

#### `DEFAULT_VESTING_DAY_OF_MONTH`

The day-of-month rule that applies when none is given: `"VESTING_START_DAY"`.

### Laying out a schedule and allocating shares

This takes two steps. `expandStatementGrid` gives the dates and the fraction of the grant
that falls on each. `allocateWithProvenance` turns the fractions into whole shares.

```ts
import assert from "node:assert/strict";
import {
  allocateWithProvenance,
  expandStatementGrid,
  numericToFraction,
} from "@vestlang/vesting-math";

// The whole grant, in four quarterly installments from January 1, with no cliff.
const events = expandStatementGrid(
  {
    anchor: "2025-01-01",
    origin: "2025-01-01",
    period: 3,
    periodType: "MONTHS",
    occurrences: 4,
    stmtFraction: numericToFraction("1"),
    statementOrder: 1,
    dom: undefined,
  },
  { kind: "none" },
);
assert.deepEqual(events[0], {
  date: "2025-04-01",
  fractionOfGrant: { numerator: 1n, denominator: 4n },
  statementOrder: 1,
  occurrence: 1,
});

// 10 shares don't divide by four. The running total is rounded down: 2, 5, 7, 10.
assert.deepEqual(allocateWithProvenance(events, 10).installments, [
  { date: "2025-04-01", amount: 2 },
  { date: "2025-07-01", amount: 3 },
  { date: "2025-10-01", amount: 2 },
  { date: "2026-01-01", amount: 3 },
]);

// With a grant date of August 1, the first two installments vest on it together.
assert.deepEqual(allocateWithProvenance(events, 10, "2025-08-01").installments, [
  { date: "2025-08-01", amount: 5 },
  { date: "2025-10-01", amount: 2 },
  { date: "2026-01-01", amount: 3 },
]);
```

#### `expandStatementGrid`

`expandStatementGrid(params, cliff)` decides which dates one statement vests on and what
fraction of the grant falls on each. Without a cliff, every installment gets an equal
fraction. With one, everything due on or before the cliff date is replaced by a lump on that
date, and the rest is split equally over the installments after it. It returns a list of
`RawEvent`.

It doesn't check its inputs or limit the number of installments; see `MAX_INSTALLMENTS`.
It throws if a `fixed` cliff falls before the statement starts, or if one releases less than
100% and no installment falls after it to carry the rest.

#### `GridParams`

What `expandStatementGrid` needs to know about a statement:

- `anchor`: the date the statement starts from. The first installment is one period later;
- `origin`: the date whose day of the month the installments keep. It is the first
  statement's start when statements follow one another, and otherwise the same as `anchor`;
- `period`, `periodType` and `occurrences`: the length of a period, its unit, and the
  number of installments;
- `stmtFraction`: the statement's share of the grant, as a `Fraction`;
- `statementOrder`: a number identifying the statement, carried through to the results;
- `dom`: the day-of-month rule, as for `addPeriod`, or undefined for the default.

#### `CliffInput`

The cliff to apply, chosen by its `kind`:

- `none`: no cliff;
- `fixed`: a lump of a stated `percentage` of the statement, on `baselineDate`;
- `proportional`: a cliff set by an event that has happened. The lump falls on the event's
  date, `firing`, or on `floor` if that is given and later. Its size is the share of
  installments due by then. If none were due, there is no lump;
- `skip`: nothing vests, for example because the event hasn't happened. The result is an
  empty list.

#### `RawEvent`

One date in a laid-out schedule: the `date`, the `fractionOfGrant` that vests on it, the
`statementOrder` it came from, and `occurrence`, its position in the statement counting from
1, or 0 for a cliff's lump.

#### `allocateWithProvenance`

`allocateWithProvenance(events, totalShares, grantDate?)` decides how many whole shares vest
on each date. It sorts the events by date, then statement order, then occurrence, and keeps
one running total across all of them, rounded down as in `cumulativeRoundDown`. If the
fractions add up to exactly 1, the shares add up to `totalShares`. An event that rounds to
zero shares is left out. If `grantDate` is given, pre-grant shares are combined into one
installment on it.

#### `ProvenancedAllocation`

The result of `allocateWithProvenance`: `installments`, a list of dates and share amounts,
and `contributions`, the same shares broken down by the event they came from.

#### `AllocationContribution`

One entry of `contributions`: the `date` the shares vest, the `scheduledDate` they had before
the grant date was applied, the `statementOrder` and `occurrence` of the event, and the
`amount` of shares.

#### `cumulativeRoundDown`

`cumulativeRoundDown(totalShares, cumulativeFraction)` decides how many whole shares have
vested once a given fraction of the grant has: the exact product, rounded down. OCF calls this
rule `CUMULATIVE_ROUND_DOWN`. The fraction is a `BigRational` and may be more than one. It
throws if `totalShares` is not a safe integer, if the denominator is below one, or if the
result is too large for a JavaScript number to hold exactly.

#### `MAX_INSTALLMENTS`

The most installments one schedule may have, summed over its statements: 10,000. It guards
against a mistyped schedule using up memory. Nothing in this package enforces it. The caller
has to check it before laying a schedule out, as core does when it validates a template.

### Fractions and stored decimals

#### `numericToFraction`

`numericToFraction(value)` reads an OCF `Numeric`, a decimal string with at most ten decimal
places, as an exact `Fraction` in lowest terms: `"0.25"` is 1/4. It throws if the string isn't
a `Numeric`, or if the value is too large for a `Fraction` to hold exactly.

#### `Fraction`

An exact fraction whose `numerator` and `denominator` are ordinary numbers. A statement's
share of the grant and a cliff's percentage are given this way.

#### `BigRational`

An exact fraction whose `numerator` and `denominator` are `bigint`. Multiplying two stored
percentages can need more digits than an ordinary number holds, so the arithmetic uses this
type.

## Exported for the compiler

These are exported only because `@vestlang/core` needs them to validate a template. Other code
shouldn't rely on them.

### `installmentCapMessage`

`installmentCapMessage(total)` gives the wording of the error for a schedule of `total`
installments, when that is over `MAX_INSTALLMENTS`. It doesn't do the comparison.

### `sumShares`

`sumShares(shares)` decides whether a list of `Numeric` shares of a grant comes to more than,
less than or exactly the whole of it. It returns the exact `total`, as a decimal string, and a
`status` of `"over"`, `"under"` or `"exact"`. It throws on a share that is negative or isn't a
`Numeric`.

### `NUMERIC_PATTERN_SOURCE`

The regular expression, as a string, that decides whether a string is an OCF `Numeric`.

### `isValidCalendarDate`

`isValidCalendarDate(text)` decides whether a string is a real date written as `YYYY-MM-DD`, in
the years 0001 to 9999. `2025-02-31` is not.

### `tryNumericToFraction`

`tryNumericToFraction(value)` does what `numericToFraction` does, but returns `null` where that
one throws.

## License

MIT
