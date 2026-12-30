# @vestlang/mcp-server

## 0.2.0

### Minor Changes

- 0ce9d5e: The day-of-month policy now lives in one place, `vesting_day_of_month` on each schedule in the template. The per-grant runtime no longer has a `vestingDayOfMonth` field, and `statementAnchors` takes two arguments, the statements and the start date.

  If you have saved grants that carry `vestingDayOfMonth` on the runtime, move the value onto each schedule that steps in months or years:
  - In `@vestlang/core`, `compile` and `compileWithProvenance` ignore the runtime field, so a schedule without its own `vesting_day_of_month` vests under the default, `VESTING_START_DAY`.
  - In the MCP server, `vestlang_rehydrate` refuses a saved grant whose runtime still has the field.

  The policy also no longer affects a schedule that steps in days, which matches OCF's description of the field. Dates move in one case: a cliff counted in months, under a policy other than the default, on a schedule that steps in days or on a statement with no recurring schedule. That cliff now falls a plain number of calendar months after the statement's start. For example, `VEST FROM DATE 2025-01-15 OVER 120 days EVERY 30 days CLIFF 2 months` under `LAST_DAY_OF_MONTH` has its cliff on 2025-03-15, where it used to be 2025-03-31. The number of shares released at the cliff follows the new date. A `BEFORE` or `AFTER` condition on such a cliff is judged against the new date too, so its outcome can change.

- 3632db9: A new warning, `stored-percentage-rounding`, tells you when saving percentages to ten decimal places changes how many shares a statement gets. This happens only on very large grants: a third of a trillion shares, for example, is delivered as 333,333,333,400 rather than 333,333,333,333. The warning names the statement and gives both counts. No share amounts change, and the schedule is still valid and can still be saved. If your code switches over every finding `kind`, add a case for this one.

### Patch Changes

- 6113415: Type names now follow OCF's own. The date alias `OCTDate` is renamed `OCFDate`, and the percentage alias `Numeric` is renamed `OCFNumeric`; both are now OCF's types re-exported from `@open-captable/ocf-types` rather than local copies. `compile` in `@vestlang/core` now returns OCF's `OCFVesting[]` (the same `{ date, amount }` shape as before), and the `CompiledEvent` type is removed. Update imports of `OCTDate`, `Numeric` or `CompiledEvent` to the new names. Runtime behavior is unchanged.
- eb4c5b7: `@vestlang/core` now exports `compileWithProvenance(template, totalShares, runtime)`, which compiles a template and also tells you which statement the shares came from. It returns two lists:
  - `installments`: the same schedule `compile` returns, with each amount as a number instead of a string.
  - `contributions`: the same shares broken down by statement. Each row gives the statement's `order`, its position in that statement's schedule, the date the shares vest, the date they were scheduled for before the grant date was taken into account, and the amount.

  The types `CompiledWithProvenance` and `CompiledContribution` are exported with it.

  Two functions are removed, which is a breaking change if you call them:
  - `compileToInstallments`: use `compileWithProvenance(template, totalShares, runtime).installments`, which returns the same thing.
  - `expandTemplateToRawEvents`: there is no direct replacement. If you used it to work out which statement each share came from, `compileWithProvenance` now does that for you.

  The same names are added and removed under `core` in `@vestlang/vestlang`. `compile` returns what it always has, and the MCP server's tools give the same results as before.

- 1342ab2: Internal restructuring only: the analysis that decides whether a BEFORE/AFTER condition can ever be met moved into its own package inside the repository. The tools, their inputs, and their results are the same as before.
- 8a8ea37: `@vestlang/core` now exports `CONTINGENT_START_SENTINEL` and `isContingentStartSentinel`. The constant is `9999-12-31`, the reserved date a stored runtime carries as its `startDate` while the vesting start waits on an event that hasn't happened; `compile` returns no tranches for it. Use the check to recognize such a runtime, or to refuse that date where a user supplies one. Both are also reachable through `core` in `@vestlang/vestlang`.

  The `@vestlang/vestlang/authoring` entry now imports `@vestlang/core`, which is already a dependency of the package, so there is nothing extra to install. Parsing, compiling and validation are unchanged, and the MCP server's tools behave as before.

- 5a9f77c: `@vestlang/core` now exports the types of what `compile` takes in, so you can annotate those values without deriving the types from a function signature: `VestingRuntime` (a grant's start date, grant date and event firings), `RuntimeBase` (the same without the firings), `EventFiring` (one event and the date it happened), and `OCFVestingStatement` (one statement of a template, either scheduled or a pure milestone). From `@vestlang/vestlang` they are reachable as `core.VestingRuntime` and so on.

  Only types were added. Compiled schedules, validation and the MCP server's tools behave as before.

- 34ef914: `@vestlang/core` no longer exports `assertValidVestingScheduleTemplate` or `assertValidVestingRuntime`, and they are no longer reachable as `core.…` from `@vestlang/vestlang`. This is a breaking change if you call them. Use `validateVestingScheduleTemplate` and `validateVestingRuntime` instead: they report the same problems in an `errors` list without throwing.

  `compile` still runs both checks and throws the same errors. Nothing the MCP server returns changes.

- 51b6d63: Internal cleanup only: helpers used only by a private tool that has been removed are gone. The tools, their inputs, and their results are the same as before.
- 0fa68a0: An installment that is waiting on an event, or that can never vest, is no longer listed when it would carry zero shares. This happens when a grant has fewer shares than installments: two shares over four months used to list four waiting installments, two of them empty, and now lists the two that carry a share. The remaining installments, their dates or steps, and their total are unchanged.
- 64cf263: Internal restructuring only: the code that merges same-date installments for display, and the limit on how many named events a call may supply, moved between packages inside the repository. The tools, their inputs (including the 1000-event limit), and their results are the same as before.
- 24d986c: Internal only: the bundled calculation engine now lists what each of its packages exports by name. The tools, their inputs, and their results are the same as before.
- 415cdf5: Internal restructuring only: some date comparison and day-counting helpers moved between packages inside the repository. The tools, including `vestlang_date_diff`, their inputs, and their results are the same as before.
- b289447: The OCF vesting types (`OCFVestingTermsV2` and friends) now come from OCF's published `@open-captable/ocf-types` package, which both `@vestlang/core` and `@vestlang/vestlang` declare as a dependency. Their type declarations import from it instead of carrying a copy of the OCF types. The vesting shapes are unchanged, and the MCP server's behavior is unchanged.
- 7b3fd6b: Internal only: the bundled package that does the date and share arithmetic is now called `@vestlang/vesting-math`. The tools, their inputs, and their results are the same as before.
- 445fd9a: The error shown when a grant is too large to allocate exactly now reads "shares vested (…) exceed Number.MAX_SAFE_INTEGER; the grant or schedule is too large to allocate exactly", with the share total filled in, instead of starting with the name of an internal function. The same grants are refused as before, and calculated schedules are unchanged.
- d6652e3: Internal restructuring only: the bundled rules package, the part of the engine that holds the date and share arithmetic, no longer depends on vestlang's helper packages. The tools, their inputs, and their results are the same as before.
- d2d8e9a: Internal restructuring only: the bundled calculation engine now has its own code for exact fractions and for reading stored percentages. The tools, their inputs, and their results are the same as before.
- 152dee8: On large grants, amounts still waiting on an event are now sized the way they will be delivered, so the listed installments no longer total more or less than the grant. For example, a third vesting by date followed by two thirds held on an event used to list 67 shares too many on a grant of a trillion shares. This applies to schedules that reduce to a single template; a waiting amount can move by up to about one share for every ten billion in the grant.
- a8809af: `@vestlang/core` now exports `statementAnchors`, along with its `StatementAnchor` result type. Given a template's statements and the vesting start date, it returns the date each statement starts from: the first starts on the vesting start, and each later one starts where the one before it ended. It is also reachable as `core.statementAnchors` from `@vestlang/vestlang`. Compiled schedules are unchanged, and the MCP server's tools behave as before.
- 975950d: Internal only: the bundled calculation engine now steps every date through one shared function. The tools, their inputs, and their results are the same as before.
- a1a3688: `@vestlang/core` now reports how much of the grant a template allocates as a plain fact instead of a list of vestlang findings. This is a breaking change for anyone calling the two functions below; both are also reachable through `core` in `@vestlang/vestlang`.
  - `templateAllocationFindings(template, totalShares)` is removed. Call `templateAllocation(template)` instead. It returns `{ total, status }`: `total` is the exact sum of the statements' percentages as an OCF Numeric string (`"1.5"`), and `status` is `"over"`, `"under"` or `"exact"`. It throws on a percentage that is negative or not a Numeric.
  - `validateTemplateAllocatable` no longer takes `totalShares`: call `validateTemplateAllocatable(template)`. Its result now depends on `structurallyValid`. A malformed template gives `{ structurallyValid: false, valid: false, errors }`; a well-formed one gives `{ structurallyValid: true, valid, allocation }`, where `allocation` is the `{ total, status }` above. The `findings` field is gone, and `errors` is present only on a malformed template. `valid` still means well-formed and not over 100%.

  The under-allocation warning used to be skipped for a zero-share grant. `status` says `"under"` whatever the grant size, so a caller that wants that exception should check the share count itself.

  The MCP server's tools behave as before, with one narrow exception in `vestlang_rehydrate`: a stored template whose percentages are each valid but add up to an enormous total (hundreds of thousands of times the grant) used to be refused as a malformed percentage and is now refused as over-allocating. It is refused either way.

- 30f8ed9: Vesting templates that carry OCF's optional `comments` are now accepted. The validators and `compile` in `@vestlang/core`, and the MCP server's `vestlang_rehydrate`, used to reject such a template even though it is valid OCF. Comments have no effect on the computed schedule.

  A field that isn't in OCF's published types is still rejected, and `@vestlang/core` now says which one: a misspelled `coments` reports `coments: is not a recognized field`, and an extra `note` on the first statement reports `statements[0].note: is not a recognized field`. Each unrecognized field gets its own error, where before there was a single "Invalid input" that didn't name it.

- 189fdb4: The `vestlang_rehydrate` tool now describes every field of the stored template it takes. Clients see what each field means, and the descriptions spell out two points that are easy to get wrong: a cliff's `percentage` is a share of its statement rather than of the whole grant, and a schedule without a `vesting_day_of_month` uses `VESTING_START_DAY`, while one counted in days isn't affected by the field at all.

  Error messages for a malformed template change too. An error now points at the exact field, such as a cliff's `percentage`, where a fault inside a statement used to be reported as "Invalid input" on the whole statement. A few basic mistakes read more tersely than before: a missing template, or one whose `statements` isn't a list, now says only "Invalid input" at that field. Which templates are accepted has not changed.

- 57a9b41: Internal restructuring only: the rules that check a stored vesting template moved to sit beside the validator that uses them inside the repository. The tools, their inputs, and their results are the same as before.
- 3b8ebec: Internal restructuring only: the tool definitions moved into their own package inside the repository. The tools, their inputs, their results, and their error messages are the same as before.
- 0960122: A persisted schedule whose event-held cliff is measured from the vesting start now reloads. `VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo` persisted fine but `rehydrate` refused the artifact as corrupt (`rehydrate-corrupt-definition`). It now reloads, and the cliff is measured from the start of the segment it sits on, as it was when the schedule was evaluated: for a `THEN` tail that is where the previous segment ended, not the grant's start. While a contingent start hasn't fired yet, such a cliff simply waits on the start.

  Evaluate no longer lets a later `THEN` or `PLUS` segment reuse an earlier segment's vesting-start-relative cliff date. Two segments with the same `CLIFF vestingStart + 2 months AFTER EVENT ipo` text used to share one held date, so the later segment released early; each segment now gets its own condition id and holds until its own cliff. Programs of that shape will see different condition ids and installments from evaluate and persist.

## 0.1.0

### Minor Changes

- e0c010d: The MCP server can now serve over Streamable HTTP as well as stdio, for running vestlang
  as a shared service inside your own network: `npx -y @vestlang/mcp-server --http` listens
  on `POST /mcp` with a `GET /health` probe. Configure it with `VESTLANG_MCP_PORT` (default
  `3000`), `VESTLANG_MCP_HOST` (default `127.0.0.1`) and `VESTLANG_MCP_ALLOWED_HOSTS`.

  It is stateless — a fresh server and transport per request — and ships unauthenticated, so
  the network perimeter is yours to own; the README covers the security posture and the
  deployment shapes. With no arguments the server still speaks stdio exactly as before,
  though an unrecognized argument is now a usage error instead of being ignored.

- f68d756: Publish the MCP server to npm. An MCP host can now launch it with
  `npx -y @vestlang/mcp-server` — no clone, no build. The private workspace
  packages are bundled into the published artifact, so the only runtime
  dependencies are `@modelcontextprotocol/sdk` and `zod`.

### Patch Changes

- bee58ec: Schedules whose shares are exact whole numbers of shares now vest those whole numbers.
  A vesting percentage is written to storage as a ten-place decimal, and it used to be
  cut short there — so a third of a 30,000-share grant stored as `0.3333333333` and paid
  9,999 on the cliff, and `19/48 VEST … THEN 29/48 VEST …` of 48,000 paid 18,999 where
  19,000 was exact. Percentages now round up to the ten-place grid instead, which the
  share math's rounding-down absorbs: `VEST OVER 3 years EVERY 1 year CLIFF 1 year` over
  30,000 shares vests 10,000 a year, and the 19/48 split pays its 19,000.

  Multi-statement schedules are written as running totals rounded to the grid, so the
  set still adds up to exactly what was authored — a schedule that leaves shares
  unvested keeps leaving them, and one that over-allocates is still refused rather than
  reshaped. A single tranche can now land one share high (and a later one one share low)
  at grants above roughly a billion shares; the schedule total is unaffected.

  The `precision-insufficient` warning is correspondingly quieter. It no longer fires
  where the stored decimal now lands the right count, and no longer recommends a
  replacement decimal — a value that lands one grant is wrong at the next, and a stored
  template carries no grant. It still fires where ten places genuinely cannot express the
  schedule at the grant size, and still warns conservatively for a cliff lump whose
  realized size depends on what vests before it.

- 5eb9882: `vestlang_lint`, `vestlang_evaluate`, and `vestlang_persist` now reject a gate that
  pins both sides of a BEFORE/AFTER comparison to the same non-date anchor and can never
  be satisfied whenever the event fires — for example `FROM EVENT ipo STRICTLY AFTER
EVENT ipo`, or `FROM EVENT s AFTER EVENT b AND STRICTLY BEFORE EVENT b`. Previously such
  a schedule linted clean and stored as a template even though it resolves to impossible
  the instant the referenced event fires. Lint raises a new `unsatisfiable-event-gate`
  error, evaluate reports the schedule as impossible / not representable, and persist
  refuses it. The check is firing-invariant and deliberately conservative: when an offset
  delta can't be ordered without committing to month lengths (a mixed-sign month+day
  offset), it abstains, so genuinely satisfiable gates are never flagged. Fixed-date gates
  continue to route through the existing `unsatisfiable-date-window` rule, unchanged.
