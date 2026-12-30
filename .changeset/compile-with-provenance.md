---
"@vestlang/core": minor
"@vestlang/vestlang": minor
"@vestlang/mcp-server": patch
---

`@vestlang/core` now exports `compileWithProvenance(template, totalShares, runtime)`, which compiles a template and also tells you which statement the shares came from. It returns two lists:

- `installments`: the same schedule `compile` returns, with each amount as a number instead of a string.
- `contributions`: the same shares broken down by statement. Each row gives the statement's `order`, its position in that statement's schedule, the date the shares vest, the date they were scheduled for before the grant date was taken into account, and the amount.

The types `CompiledWithProvenance` and `CompiledContribution` are exported with it.

Two functions are removed, which is a breaking change if you call them:

- `compileToInstallments`: use `compileWithProvenance(template, totalShares, runtime).installments`, which returns the same thing.
- `expandTemplateToRawEvents`: there is no direct replacement. If you used it to work out which statement each share came from, `compileWithProvenance` now does that for you.

The same names are added and removed under `core` in `@vestlang/vestlang`. `compile` returns what it always has, and the MCP server's tools give the same results as before.
