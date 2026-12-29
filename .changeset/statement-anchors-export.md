---
"@vestlang/core": minor
"@vestlang/vestlang": minor
"@vestlang/mcp-server": patch
---

`@vestlang/core` now exports `statementAnchors`, along with its `StatementAnchor` result type. Given a template's statements and the vesting start date, it returns the date each statement starts from: the first starts on the vesting start, and each later one starts where the one before it ended. It is also reachable as `core.statementAnchors` from `@vestlang/vestlang`. Compiled schedules are unchanged, and the MCP server's tools behave as before.
