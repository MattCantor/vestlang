---
"@vestlang/core": minor
"@vestlang/vestlang": minor
"@vestlang/mcp-server": patch
---

`@vestlang/core` no longer exports `assertValidVestingScheduleTemplate` or `assertValidVestingRuntime`, and they are no longer reachable as `core.…` from `@vestlang/vestlang`. This is a breaking change if you call them. Use `validateVestingScheduleTemplate` and `validateVestingRuntime` instead: they report the same problems in an `errors` list without throwing.

`compile` still runs both checks and throws the same errors. Nothing the MCP server returns changes.
