// Issue #417 — the runtime behavior the single key set has to preserve exactly.
// The structure refactor (iterate `RUNTIME_BASE_KEYS` instead of re-listing field
// names) must be byte-identical in what it produces: every present `RuntimeBase`
// field carried, every absent one omitted (not materialized as `key: undefined`),
// and the `VestingRuntime`-only `eventFirings` channel always dropped.
//
// Presence is asserted with `toHaveProperty` / `in` / `Object.keys`, never
// `toEqual`: Vitest treats `{ a: undefined }` as deep-equal to `{}`, so a
// deep-equality check would miss a stray materialized `undefined` — exactly the
// regression the "no `key: undefined`" guard cares about.

import { describe, it, expect } from "vitest";
import type { VestingRuntime } from "@vestlang/core";
import { toStoredTerms } from "../src/resolve/storable";

describe("#417 AC3 — toStoredTerms copies present RuntimeBase fields, omits absent ones, drops eventFirings", () => {
  it("a runtime with all RuntimeBase fields: each is copied", () => {
    const runtime: VestingRuntime = {
      startDate: "2025-01-01",
      grantDate: "2024-12-01",
    };
    const stored = toStoredTerms(runtime);
    expect(stored.startDate).toBe("2025-01-01");
    expect(stored.grantDate).toBe("2024-12-01");
    expect(Object.keys(stored).sort()).toEqual(["grantDate", "startDate"]);
  });

  it("a runtime with some fields: present copied, absent omitted (no materialized undefined)", () => {
    const runtime: VestingRuntime = { startDate: "2025-01-01" };
    const stored = toStoredTerms(runtime);

    expect(stored).toHaveProperty("startDate", "2025-01-01");
    // Absent fields must be genuinely absent — not present with value undefined.
    expect("grantDate" in stored).toBe(false);
    expect(Object.keys(stored)).toEqual(["startDate"]);
  });

  it("a runtime with no RuntimeBase fields: an empty StoredTerms", () => {
    const stored = toStoredTerms({});
    expect(Object.keys(stored)).toHaveLength(0);
  });

  it("a runtime carrying eventFirings yields a StoredTerms without it", () => {
    const runtime: VestingRuntime = {
      startDate: "2025-01-01",
      eventFirings: [{ event_id: "ipo", date: "2026-01-01" }],
    };
    const stored = toStoredTerms(runtime);
    expect(stored).toHaveProperty("startDate", "2025-01-01");
    // eventFirings lives only on VestingRuntime; the narrow always drops it.
    expect("eventFirings" in stored).toBe(false);
    expect(Object.keys(stored)).toEqual(["startDate"]);
  });
});
