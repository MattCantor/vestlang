---
"@vestlang/vestlang": patch
"@vestlang/core": patch
"@vestlang/mcp-server": patch
---

Vesting templates that carry OCF's optional `comments` are now accepted. The validators and `compile` in `@vestlang/core`, and the MCP server's `vestlang_rehydrate`, used to reject such a template even though it is valid OCF. Comments have no effect on the computed schedule.

A field that isn't in OCF's published types is still rejected, and `@vestlang/core` now says which one: a misspelled `coments` reports `coments: is not a recognized field`, and an extra `note` on the first statement reports `statements[0].note: is not a recognized field`. Each unrecognized field gets its own error, where before there was a single "Invalid input" that didn't name it.
