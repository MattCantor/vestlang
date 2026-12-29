---
"@vestlang/core": minor
"@vestlang/vestlang": minor
"@vestlang/mcp-server": patch
---

`@vestlang/core` now exports `CONTINGENT_START_SENTINEL` and `isContingentStartSentinel`. The constant is `9999-12-31`, the reserved date a stored runtime carries as its `startDate` while the vesting start waits on an event that hasn't happened; `compile` returns no tranches for it. Use the check to recognize such a runtime, or to refuse that date where a user supplies one. Both are also reachable through `core` in `@vestlang/vestlang`.

The `@vestlang/vestlang/authoring` entry now imports `@vestlang/core`, which is already a dependency of the package, so there is nothing extra to install. Parsing, compiling and validation are unchanged, and the MCP server's tools behave as before.
