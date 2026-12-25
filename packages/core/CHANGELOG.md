# @vestlang/core

## 0.2.0

### Minor Changes

- 6113415: Type names now follow OCF's own. The date alias `OCTDate` is renamed `OCFDate`, and the percentage alias `Numeric` is renamed `OCFNumeric`; both are now OCF's types re-exported from `@open-captable/ocf-types` rather than local copies. `compile` in `@vestlang/core` now returns OCF's `OCFVesting[]` (the same `{ date, amount }` shape as before), and the `CompiledEvent` type is removed. Update imports of `OCTDate`, `Numeric` or `CompiledEvent` to the new names. Runtime behavior is unchanged.

### Patch Changes

- b289447: The OCF vesting types (`OCFVestingTermsV2` and friends) now come from OCF's published `@open-captable/ocf-types` package, which both `@vestlang/core` and `@vestlang/vestlang` declare as a dependency. Their type declarations import from it instead of carrying a copy of the OCF types. The vesting shapes are unchanged, and the MCP server's behavior is unchanged.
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
