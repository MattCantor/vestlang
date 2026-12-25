---
"@vestlang/vestlang": patch
"@vestlang/mcp-server": patch
---

The authoring guide now says when to anchor on a date and when to anchor on an event. A stated vest date with a condition attached is `VEST FROM DATE … CLIFF EVENT …`; `FROM EVENT` is for an event that itself sets when vesting starts, and `BEFORE` / `AFTER` are for a real limit on when that event counts. `VESTLANG_AUTHORING_PROMPT`, `VESTLANG_GRAMMAR_GUIDE` and the MCP server's `vestlang://docs/grammar` resource all carry the new section. The language and its evaluation are unchanged.
