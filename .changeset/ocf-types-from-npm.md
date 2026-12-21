---
"@vestlang/core": patch
"@vestlang/vestlang": patch
"@vestlang/mcp-server": patch
---

The OCF vesting types (`OCFVestingTermsV2` and friends) now come from OCF's published `@open-captable/ocf-types` package, which both `@vestlang/core` and `@vestlang/vestlang` declare as a dependency. Their type declarations import from it instead of carrying a copy of the OCF types. The vesting shapes are unchanged, and the MCP server's behavior is unchanged.
