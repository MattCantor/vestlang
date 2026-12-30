---
"@vestlang/core": minor
"@vestlang/vestlang": minor
"@vestlang/mcp-server": patch
---

`@vestlang/core` now exports the types of what `compile` takes in, so you can annotate those values without deriving the types from a function signature: `VestingRuntime` (a grant's start date, grant date, day-of-month policy and event firings), `RuntimeBase` (the same without the firings), `EventFiring` (one event and the date it happened), and `OCFVestingStatement` (one statement of a template, either scheduled or a pure milestone). From `@vestlang/vestlang` they are reachable as `core.VestingRuntime` and so on.

Only types were added. Compiled schedules, validation and the MCP server's tools behave as before.
