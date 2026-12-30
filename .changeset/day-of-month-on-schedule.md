---
"@vestlang/core": minor
"@vestlang/vestlang": minor
"@vestlang/mcp-server": minor
---

The day-of-month policy now lives in one place, `vesting_day_of_month` on each schedule in the template. The per-grant runtime no longer has a `vestingDayOfMonth` field, and `statementAnchors` takes two arguments, the statements and the start date.

If you have saved grants that carry `vestingDayOfMonth` on the runtime, move the value onto each schedule that steps in months or years:

- In `@vestlang/core`, `compile` and `compileWithProvenance` ignore the runtime field, so a schedule without its own `vesting_day_of_month` vests under the default, `VESTING_START_DAY`.
- In the MCP server, `vestlang_rehydrate` refuses a saved grant whose runtime still has the field.

The policy also no longer affects a schedule that steps in days, which matches OCF's description of the field. Dates move in one case: a cliff counted in months, under a policy other than the default, on a schedule that steps in days or on a statement with no recurring schedule. That cliff now falls a plain number of calendar months after the statement's start. For example, `VEST FROM DATE 2025-01-15 OVER 120 days EVERY 30 days CLIFF 2 months` under `LAST_DAY_OF_MONTH` has its cliff on 2025-03-15, where it used to be 2025-03-31. The number of shares released at the cliff follows the new date. A `BEFORE` or `AFTER` condition on such a cliff is judged against the new date too, so its outcome can change.
