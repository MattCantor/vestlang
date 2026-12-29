---
"@vestlang/core": minor
"@vestlang/vestlang": minor
"@vestlang/mcp-server": patch
---

`@vestlang/core` now reports how much of the grant a template allocates as a plain fact instead of a list of vestlang findings. This is a breaking change for anyone calling the two functions below; both are also reachable through `core` in `@vestlang/vestlang`.

- `templateAllocationFindings(template, totalShares)` is removed. Call `templateAllocation(template)` instead. It returns `{ total, status }`: `total` is the exact sum of the statements' percentages as an OCF Numeric string (`"1.5"`), and `status` is `"over"`, `"under"` or `"exact"`. It throws on a percentage that is negative or not a Numeric.
- `validateTemplateAllocatable` no longer takes `totalShares`: call `validateTemplateAllocatable(template)`. Its result now depends on `structurallyValid`. A malformed template gives `{ structurallyValid: false, valid: false, errors }`; a well-formed one gives `{ structurallyValid: true, valid, allocation }`, where `allocation` is the `{ total, status }` above. The `findings` field is gone, and `errors` is present only on a malformed template. `valid` still means well-formed and not over 100%.

The under-allocation warning used to be skipped for a zero-share grant. `status` says `"under"` whatever the grant size, so a caller that wants that exception should check the share count itself.

The MCP server's tools behave as before, with one narrow exception in `vestlang_rehydrate`: a stored template whose percentages are each valid but add up to an enormous total (hundreds of thousands of times the grant) used to be refused as a malformed percentage and is now refused as over-allocating. It is refused either way.
