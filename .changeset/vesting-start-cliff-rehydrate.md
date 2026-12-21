---
"@vestlang/vestlang": patch
"@vestlang/core": patch
"@vestlang/mcp-server": patch
---

A persisted schedule whose event-held cliff is measured from the vesting start now reloads. `VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF vestingStart + 2 months AFTER EVENT ipo` persisted fine but `rehydrate` refused the artifact as corrupt (`rehydrate-corrupt-definition`). It now reloads, and the cliff is measured from the start of the segment it sits on, as it was when the schedule was evaluated: for a `THEN` tail that is where the previous segment ended, not the grant's start. While a contingent start hasn't fired yet, such a cliff simply waits on the start.

Evaluate no longer lets a later `THEN` or `PLUS` segment reuse an earlier segment's vesting-start-relative cliff date. Two segments with the same `CLIFF vestingStart + 2 months AFTER EVENT ipo` text used to share one held date, so the later segment released early; each segment now gets its own condition id and holds until its own cliff. Programs of that shape will see different condition ids and installments from evaluate and persist.

`@vestlang/core`'s compile now walks statement anchors through a helper shared with rehydrate. Its output is unchanged.
