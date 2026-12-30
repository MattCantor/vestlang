---
"@vestlang/vestlang": patch
"@vestlang/mcp-server": patch
---

On large grants, amounts still waiting on an event are now sized the way they will be delivered, so the listed installments no longer total more or less than the grant. For example, a third vesting by date followed by two thirds held on an event used to list 67 shares too many on a grant of a trillion shares. This applies to schedules that reduce to a single template; a waiting amount can move by up to about one share for every ten billion in the grant.
