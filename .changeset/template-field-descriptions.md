---
"@vestlang/mcp-server": patch
---

The `vestlang_rehydrate` tool now describes every field of the stored template it takes. Clients see what each field means, and the descriptions spell out two points that are easy to get wrong: a cliff's `percentage` is a share of its statement rather than of the whole grant, and a schedule without a `vesting_day_of_month` uses the artifact's own day-of-month setting before falling back to `VESTING_START_DAY`.

Error messages for a malformed template change too, the one exception to the unchanged error messages described elsewhere in this release. An error now points at the exact field, such as a cliff's `percentage`, where a fault inside a statement used to be reported as "Invalid input" on the whole statement. A few basic mistakes read more tersely than before: a missing template, or one whose `statements` isn't a list, now says only "Invalid input" at that field. Which templates are accepted has not changed.
