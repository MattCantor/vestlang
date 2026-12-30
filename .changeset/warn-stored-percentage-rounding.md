---
"@vestlang/vestlang": minor
"@vestlang/mcp-server": minor
---

A new warning, `stored-percentage-rounding`, tells you when saving percentages to ten decimal places changes how many shares a statement gets. This happens only on very large grants: a third of a trillion shares, for example, is delivered as 333,333,333,400 rather than 333,333,333,333. The warning names the statement and gives both counts. No share amounts change, and the schedule is still valid and can still be saved. If your code switches over every finding `kind`, add a case for this one.
