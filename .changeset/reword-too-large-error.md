---
"@vestlang/core": patch
"@vestlang/vestlang": patch
"@vestlang/mcp-server": patch
---

The error shown when a grant is too large to allocate exactly now reads "shares vested (…) exceed Number.MAX_SAFE_INTEGER; the grant or schedule is too large to allocate exactly", with the share total filled in, instead of starting with the name of an internal function. The same grants are refused as before, and calculated schedules are unchanged.
