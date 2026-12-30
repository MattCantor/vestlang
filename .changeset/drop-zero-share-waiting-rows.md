---
"@vestlang/vestlang": patch
"@vestlang/mcp-server": patch
---

An installment that is waiting on an event, or that can never vest, is no longer listed when it would carry zero shares. This happens when a grant has fewer shares than installments: two shares over four months used to list four waiting installments, two of them empty, and now lists the two that carry a share. The remaining installments, their dates or steps, and their total are unchanged.
