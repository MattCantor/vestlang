# @vestlang/core

## 0.2.0

### Minor Changes

- 6113415: Type names now follow OCF's own. The date alias `OCTDate` is renamed `OCFDate`, and the percentage alias `Numeric` is renamed `OCFNumeric`; both are now OCF's types re-exported from `@open-captable/ocf-types` rather than local copies. `compile` in `@vestlang/core` now returns OCF's `OCFVesting[]` (the same `{ date, amount }` shape as before), and the `CompiledEvent` type is removed. Update imports of `OCTDate`, `Numeric` or `CompiledEvent` to the new names. Runtime behavior is unchanged.
- eb4c5b7: `@vestlang/core` now exports `compileWithProvenance(template, totalShares, runtime)`, which compiles a template and also tells you which statement the shares came from. It returns two lists:
  - `installments`: the same schedule `compile` returns, with each amount as a number instead of a string.
  - `contributions`: the same shares broken down by statement. Each row gives the statement's `order`, its position in that statement's schedule, the date the shares vest, the date they were scheduled for before the grant date was taken into account, and the amount.

  The types `CompiledWithProvenance` and `CompiledContribution` are exported with it.

  Two functions are removed, which is a breaking change if you call them:
  - `compileToInstallments`: use `compileWithProvenance(template, totalShares, runtime).installments`, which returns the same thing.
  - `expandTemplateToRawEvents`: there is no direct replacement. If you used it to work out which statement each share came from, `compileWithProvenance` now does that for you.

  The same names are added and removed under `core` in `@vestlang/vestlang`. `compile` returns what it always has, and the MCP server's tools give the same results as before.

- 8a8ea37: `@vestlang/core` now exports `CONTINGENT_START_SENTINEL` and `isContingentStartSentinel`. The constant is `9999-12-31`, the reserved date a stored runtime carries as its `startDate` while the vesting start waits on an event that hasn't happened; `compile` returns no tranches for it. Use the check to recognize such a runtime, or to refuse that date where a user supplies one. Both are also reachable through `core` in `@vestlang/vestlang`.

  The `@vestlang/vestlang/authoring` entry now imports `@vestlang/core`, which is already a dependency of the package, so there is nothing extra to install. Parsing, compiling and validation are unchanged, and the MCP server's tools behave as before.

- 5a9f77c: `@vestlang/core` now exports the types of what `compile` takes in, so you can annotate those values without deriving the types from a function signature: `VestingRuntime` (a grant's start date, grant date and event firings), `RuntimeBase` (the same without the firings), `EventFiring` (one event and the date it happened), and `OCFVestingStatement` (one statement of a template, either scheduled or a pure milestone). From `@vestlang/vestlang` they are reachable as `core.VestingRuntime` and so on.

  Only types were added. Compiled schedules, validation and the MCP server's tools behave as before.

- 0ce9d5e: The day-of-month policy now lives in one place, `vesting_day_of_month` on each schedule in the template. The per-grant runtime no longer has a `vestingDayOfMonth` field, and `statementAnchors` takes two arguments, the statements and the start date.

  If you have saved grants that carry `vestingDayOfMonth` on the runtime, move the value onto each schedule that steps in months or years:
  - In `@vestlang/core`, `compile` and `compileWithProvenance` ignore the runtime field, so a schedule without its own `vesting_day_of_month` vests under the default, `VESTING_START_DAY`.
  - In the MCP server, `vestlang_rehydrate` refuses a saved grant whose runtime still has the field.

  The policy also no longer affects a schedule that steps in days, which matches OCF's description of the field. Dates move in one case: a cliff counted in months, under a policy other than the default, on a schedule that steps in days or on a statement with no recurring schedule. That cliff now falls a plain number of calendar months after the statement's start. For example, `VEST FROM DATE 2025-01-15 OVER 120 days EVERY 30 days CLIFF 2 months` under `LAST_DAY_OF_MONTH` has its cliff on 2025-03-15, where it used to be 2025-03-31. The number of shares released at the cliff follows the new date. A `BEFORE` or `AFTER` condition on such a cliff is judged against the new date too, so its outcome can change.

- 34ef914: `@vestlang/core` no longer exports `assertValidVestingScheduleTemplate` or `assertValidVestingRuntime`, and they are no longer reachable as `core.…` from `@vestlang/vestlang`. This is a breaking change if you call them. Use `validateVestingScheduleTemplate` and `validateVestingRuntime` instead: they report the same problems in an `errors` list without throwing.

  `compile` still runs both checks and throws the same errors. Nothing the MCP server returns changes.

- a8809af: `@vestlang/core` now exports `statementAnchors`, along with its `StatementAnchor` result type. Given a template's statements and the vesting start date, it returns the date each statement starts from: the first starts on the vesting start, and each later one starts where the one before it ended. It is also reachable as `core.statementAnchors` from `@vestlang/vestlang`. Compiled schedules are unchanged, and the MCP server's tools behave as before.
- a1a3688: `@vestlang/core` now reports how much of the grant a template allocates as a plain fact instead of a list of vestlang findings. This is a breaking change for anyone calling the two functions below; both are also reachable through `core` in `@vestlang/vestlang`.
  - `templateAllocationFindings(template, totalShares)` is removed. Call `templateAllocation(template)` instead. It returns `{ total, status }`: `total` is the exact sum of the statements' percentages as an OCF Numeric string (`"1.5"`), and `status` is `"over"`, `"under"` or `"exact"`. It throws on a percentage that is negative or not a Numeric.
  - `validateTemplateAllocatable` no longer takes `totalShares`: call `validateTemplateAllocatable(template)`. Its result now depends on `structurallyValid`. A malformed template gives `{ structurallyValid: false, valid: false, errors }`; a well-formed one gives `{ structurallyValid: true, valid, allocation }`, where `allocation` is the `{ total, status }` above. The `findings` field is gone, and `errors` is present only on a malformed template. `valid` still means well-formed and not over 100%.

  The under-allocation warning used to be skipped for a zero-share grant. `status` says `"under"` whatever the grant size, so a caller that wants that exception should check the share count itself.

  The MCP server's tools behave as before, with one narrow exception in `vestlang_rehydrate`: a stored template whose percentages are each valid but add up to an enormous total (hundreds of thousands of times the grant) used to be refused as a malformed percentage and is now refused as over-allocating. It is refused either way.

### Patch Changes

- e32fc86: Documentation only. The `@vestlang/core` README now documents every function, constant and type the package exports, with examples you can run. It also points out that `compile` accepts a template that allocates more than 100% of the grant, and shows how to check for that first. The `@vestlang/vestlang` README now describes how vestlang, the compiler and the math package divide the work. No code changed.
- b289447: The OCF vesting types (`OCFVestingTermsV2` and friends) now come from OCF's published `@open-captable/ocf-types` package, which both `@vestlang/core` and `@vestlang/vestlang` declare as a dependency. Their type declarations import from it instead of carrying a copy of the OCF types. The vesting shapes are unchanged, and the MCP server's behavior is unchanged.
- 445fd9a: The error shown when a grant is too large to allocate exactly now reads "shares vested (…) exceed Number.MAX_SAFE_INTEGER; the grant or schedule is too large to allocate exactly", with the share total filled in, instead of starting with the name of an internal function. The same grants are refused as before, and calculated schedules are unchanged.
- 30f8ed9: Vesting templates that carry OCF's optional `comments` are now accepted. The validators and `compile` in `@vestlang/core`, and the MCP server's `vestlang_rehydrate`, used to reject such a template even though it is valid OCF. Comments have no effect on the computed schedule.

  A field that isn't in OCF's published types is still rejected, and `@vestlang/core` now says which one: a misspelled `coments` reports `coments: is not a recognized field`, and an extra `note` on the first statement reports `statements[0].note: is not a recognized field`. Each unrecognized field gets its own error, where before there was a single "Invalid input" that didn't name it.

- 0960122: A persisted schedule whose event-held cliff is measured from the vesting start now reloads. `VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo` persisted fine but `rehydrate` refused the artifact as corrupt (`rehydrate-corrupt-definition`). It now reloads, and the cliff is measured from the start of the segment it sits on, as it was when the schedule was evaluated: for a `THEN` tail that is where the previous segment ended, not the grant's start. While a contingent start hasn't fired yet, such a cliff simply waits on the start.

  Evaluate no longer lets a later `THEN` or `PLUS` segment reuse an earlier segment's vesting-start-relative cliff date. Two segments with the same `CLIFF vestingStart + 2 months AFTER EVENT ipo` text used to share one held date, so the later segment released early; each segment now gets its own condition id and holds until its own cliff. Programs of that shape will see different condition ids and installments from evaluate and persist.

## 0.1.2

### Patch Changes

- 26b8dd2: `vestlang_evaluate` now reports an over-allocating schedule as `valid: false` even
  when `grant_quantity` is 0, matching `vestlang_persist`, `vestlang_lint`, and
  rehydrate. A zero-share grant previously suppressed the over-allocation finding, so
  these tools disagreed on the same program. Under-allocation stays silent at a
  zero-share grant (there is nothing left to leave unvested). The `@vestlang/core`
  template checkers `validateTemplateAllocatable` / `templateAllocationFindings` inherit
  the fix and now flag an over-allocating template at grant 0.

## 0.1.1

### Patch Changes

- 9550f7b: Repair the published declaration bundle. tsup's declaration bundler
  (rollup-plugin-dts) mis-resolved zod v4's `.d.cts` re-export specifiers and
  spliced ~30 lines of zod's compiled CommonJS runtime into `dist/index.d.ts` and
  `dist/index.d.cts`, so any consumer compiling with `skipLibCheck: false` failed
  with TS1046/TS1039 inside the package. Core now builds with tsdown; the
  declaration bundle is fully self-contained (no imports, no runtime code) and
  compiles clean under `skipLibCheck: false` on both the ESM and CJS sides.
