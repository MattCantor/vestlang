# @vestlang/vestlang

## 0.8.0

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

- 3632db9: A new warning, `stored-percentage-rounding`, tells you when saving percentages to ten decimal places changes how many shares a statement gets. This happens only on very large grants: a third of a trillion shares, for example, is delivered as 333,333,333,400 rather than 333,333,333,333. The warning names the statement and gives both counts. No share amounts change, and the schedule is still valid and can still be saved. If your code switches over every finding `kind`, add a case for this one.

### Patch Changes

- 0fa68a0: An installment that is waiting on an event, or that can never vest, is no longer listed when it would carry zero shares. This happens when a grant has fewer shares than installments: two shares over four months used to list four waiting installments, two of them empty, and now lists the two that carry a share. The remaining installments, their dates or steps, and their total are unchanged.
- e32fc86: Documentation only. The `@vestlang/core` README now documents every function, constant and type the package exports, with examples you can run. It also points out that `compile` accepts a template that allocates more than 100% of the grant, and shows how to check for that first. The `@vestlang/vestlang` README now describes how vestlang, the compiler and the math package divide the work. No code changed.
- b289447: The OCF vesting types (`OCFVestingTermsV2` and friends) now come from OCF's published `@open-captable/ocf-types` package, which both `@vestlang/core` and `@vestlang/vestlang` declare as a dependency. Their type declarations import from it instead of carrying a copy of the OCF types. The vesting shapes are unchanged, and the MCP server's behavior is unchanged.
- 445fd9a: The error shown when a grant is too large to allocate exactly now reads "shares vested (…) exceed Number.MAX_SAFE_INTEGER; the grant or schedule is too large to allocate exactly", with the share total filled in, instead of starting with the name of an internal function. The same grants are refused as before, and calculated schedules are unchanged.
- 152dee8: On large grants, amounts still waiting on an event are now sized the way they will be delivered, so the listed installments no longer total more or less than the grant. For example, a third vesting by date followed by two thirds held on an event used to list 67 shares too many on a grant of a trillion shares. This applies to schedules that reduce to a single template; a waiting amount can move by up to about one share for every ten billion in the grant.
- 30f8ed9: Vesting templates that carry OCF's optional `comments` are now accepted. The validators and `compile` in `@vestlang/core`, and the MCP server's `vestlang_rehydrate`, used to reject such a template even though it is valid OCF. Comments have no effect on the computed schedule.

  A field that isn't in OCF's published types is still rejected, and `@vestlang/core` now says which one: a misspelled `coments` reports `coments: is not a recognized field`, and an extra `note` on the first statement reports `statements[0].note: is not a recognized field`. Each unrecognized field gets its own error, where before there was a single "Invalid input" that didn't name it.

- 0960122: A persisted schedule whose event-held cliff is measured from the vesting start now reloads. `VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo` persisted fine but `rehydrate` refused the artifact as corrupt (`rehydrate-corrupt-definition`). It now reloads, and the cliff is measured from the start of the segment it sits on, as it was when the schedule was evaluated: for a `THEN` tail that is where the previous segment ended, not the grant's start. While a contingent start hasn't fired yet, such a cliff simply waits on the start.

  Evaluate no longer lets a later `THEN` or `PLUS` segment reuse an earlier segment's vesting-start-relative cliff date. Two segments with the same `CLIFF vestingStart + 2 months AFTER EVENT ipo` text used to share one held date, so the later segment released early; each segment now gets its own condition id and holds until its own cliff. Programs of that shape will see different condition ids and installments from evaluate and persist.

- Updated dependencies [6113415]
- Updated dependencies [eb4c5b7]
- Updated dependencies [8a8ea37]
- Updated dependencies [5a9f77c]
- Updated dependencies [0ce9d5e]
- Updated dependencies [34ef914]
- Updated dependencies [e32fc86]
- Updated dependencies [b289447]
- Updated dependencies [445fd9a]
- Updated dependencies [a8809af]
- Updated dependencies [a1a3688]
- Updated dependencies [30f8ed9]
- Updated dependencies [0960122]
  - @vestlang/core@0.2.0

## 0.7.0

### Minor Changes

- 13d033a: `vestlang_persist` now stores a cliff `EARLIER OF` whose arms all reference an event
  (for example `CLIFF EARLIER OF (event IPO before …, event CIC before …)`) instead of
  refusing it as unrepresentable. The persisted artifact carries one `event_condition`
  plus the `EARLIER OF` recipe in the sidecar — the same shape the construct already got
  when nested under a `LATER OF` — and `vestlang_evaluate` reports it as a storable
  template. An `EARLIER OF` with any plain time/date arm is unchanged.
- d6c2057: New `@vestlang/vestlang/authoring` subpath for turning prose into vestlang when you
  call an LLM yourself. It ships the authoring prompt, a `validateVestlang` parse-and-lint
  check, the corrective re-prompt, and `authorVestlang` — a propose → verify → refine loop
  that grows one conversation across attempts. There is no model SDK and no transport: you
  supply a `complete` function that runs a single turn against whatever client you already
  use, and the loop calls it up to `maxAttempts` times.

  A reply of exactly `INDETERMINATE` comes back as its own outcome rather than a failure, so
  prose that pins down no schedule is distinguishable from prose the model got wrong. Note
  that a successful result attests the statement parses and lints — not that it means what
  the prose meant; pair it with `verifyObservations` when you have figures to check against.

  The main `@vestlang/vestlang` entry is unchanged, and the prompt does not load unless you
  import the subpath.

- 6c3a557: Add `VESTLANG_GRAMMAR_GUIDE` to `@vestlang/vestlang/authoring`: the same grammar
  material as `VESTLANG_AUTHORING_PROMPT` — the statement form, anchors, selectors,
  conditions, worked translations, and the mistakes that fail validation — with the
  reply-format rules left out, so you can hand it to a chat agent or drop it into
  your own docs without telling the reader to answer with a bare DSL string.

  `VESTLANG_AUTHORING_PROMPT` changes by one sentence in the process: the bullet
  that read "One reply may hold more than one statement" now reads "One program may
  hold more than one statement", since both texts are built from one template. What
  it teaches is unchanged, but the string is no longer byte-identical to the last
  release — worth a look if you snapshot it or diff it in your own tests.

- 2260731: `vestlang_infer_schedule` (and the `inferSchedule` library) now accept an optional
  `grant_quantity` — the stated grant total to check the reconstructed stream
  against. It is diagnostic only: the inferred schedule, the emitted DSL, and the
  returned context are unchanged, and a mismatch is never refused. When supplied,
  the result carries `diagnostics.coverage` (`{ grantQuantity, trancheSum, delta,
status }`, where `status` is `complete` / `partial` / `over`) plus a human note
  when the tranche sum disagrees with the stated grant — the deterministic tell that
  a sparse slice was read as a whole grant. Omit it and the output is unchanged.

### Patch Changes

- 26b8dd2: `vestlang_evaluate` now reports an over-allocating schedule as `valid: false` even
  when `grant_quantity` is 0, matching `vestlang_persist`, `vestlang_lint`, and
  rehydrate. A zero-share grant previously suppressed the over-allocation finding, so
  these tools disagreed on the same program. Under-allocation stays silent at a
  zero-share grant (there is nothing left to leave unvested). The `@vestlang/core`
  template checkers `validateTemplateAllocatable` / `templateAllocationFindings` inherit
  the fix and now flag an over-allocating template at grant 0.
- 056449b: The projection now presents one vested tranche per date. When a schedule lands
  multiple installments on the same day — overlapping `PLUS` arms, or an events-only
  grid the engine can't fold into a single template — the same-date amounts are
  summed into one tranche with strictly increasing dates, instead of surfacing as
  duplicate-date rows. `verifyObservations` grades against this folded projection, so
  its nearest-tranche pointer reports the per-date total rather than one arm's slice.
  Share totals and the over-allocation validity channel are unchanged.
- 503a1a8: Faster cold start for consumers that don't validate a persisted template. The
  `@vestlang/vestlang/authoring` subpath (and any code path that only authors or lints
  vestlang) no longer builds the canonical vesting schema at import time — bundlers now
  tree-shake roughly 20 ms of Zod setup out of it. Paths that do validate are unchanged.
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
- Updated dependencies [26b8dd2]
  - @vestlang/core@0.1.2

## 0.6.0

### Minor Changes

- dfb6e9e: Export `summarizeVerification`, the one-line human summary composed from a `verifyObservations` result, so consumers can share it instead of hand-copying the composition.

## 0.5.1

### Patch Changes

- 9550f7b: Build with tsdown instead of tsup (no longer actively maintained), completing
  the repo-wide migration. The published artifact is unchanged in shape and
  content — same entry points, self-contained declarations, `@vestlang/core` and
  `zod` external as real dependencies.
- Updated dependencies [9550f7b]
  - @vestlang/core@0.1.1

## 0.5.0

### Minor Changes

- 55c0d77: Add `verifyObservations`, a read that grades a proposed vesting schedule against
  dated observations — balance snapshots (vested/unvested share counts) and exact
  tranches — reporting each supplied figure's gap from the schedule's own prediction
  as a percent of the grant. Exposed through the umbrella and as the
  `vestlang_verify_observations` MCP tool.

## 0.4.0

### Minor Changes

- Consolidate the vesting engine into a new standalone `@vestlang/core` package and re-home the umbrella on the `@vestlang` scope.
  - **New `@vestlang/core`** (published separately, dual CJS/ESM): the Carta-aligned canonical interchange engine — exact-rational allocator, time-based cliff, structural + runtime validation. The umbrella now depends on it as a real external dependency (shipped once), while still inlining the other internal packages.
  - **Umbrella renamed** `@nathamcrewott/vestlang` → `@vestlang/vestlang`. The public `evaluate*` / `parse` / `lint` / `stringify` / `inferSchedule` surface is unchanged; `core` is newly re-exported.
  - **PORTION numeric change (intentional):** allocation now uses a single cumulative round-down across the whole ordered template (exact `Fraction`, floored), replacing per-PORTION float rounding. Totals telescope exactly to grant quantity. Output can differ at the share level from prior releases for multi-PORTION schedules; this is a deliberate correctness fix, not a regression.

## 0.3.3

### Patch Changes

- Tidy the README install section — drop the now-irrelevant "no registry configuration needed" note (a leftover from the GitHub Packages era).

## 0.3.2

### Patch Changes

- Sync the README API/Types sections with the 0.3.x exports: document `inferSchedule`, `stringify`/`stringifyProgram`/`stringifyStatement`, and the previously-undocumented types (inferrer types, lint types, installment states, `OCTDate`, `RawProgram`, `VestedResult`).

## 0.3.1

### Patch Changes

- Fix the bundled README: correct the package name and switch the install instructions to public npm (previously referenced the old `@mattcantor` name and GitHub Packages).

## 0.3.0

### Minor Changes

- Bundle the post-0.2.3 fixes and features into the published facade: evaluator seed-day drift fix (correct tranche dates for day-29/30/31-seeded monthly schedules), CLIFF grantDate guard repair, bareword system-event anchors, stringify sugar, and the new schedule inferrer (`inferSchedule`).

## 0.2.2

### Patch Changes

- 8f4f3f9: Prepare packages for publishing to GitHub Package Registry
  - Updated all publishConfig to target GitHub Package Registry consistently
  - Updated exports to put types condition first for proper module resolution
  - Added files fields to ensure only dist is published
  - Updated tsconfig for NodeNext module resolution compatibility
  - Added .js extensions to imports for NodeNext consumers
  - Moved @vestlang/\* from devDependencies to dependencies in facade for type resolution

- Updated dependencies [8f4f3f9]
  - @vestlang/types@0.1.1
  - @vestlang/dsl@0.1.1
  - @vestlang/evaluator@0.1.1
  - @vestlang/stringify@0.1.1
  - @vestlang/normalizer@0.1.1
  - @vestlang/linter@0.1.1
