// The reserved date a contingent vesting start stores in `runtime.startDate`.
//
// A start that waits on a named event has no calendar date until the event
// fires, so the stored runtime carries this blatantly fake far-future date in its
// place, and the real recipe sits outside the template in a reserved `evt:start`
// sidecar entry, to be re-derived on reload.
//
// The value belongs to the compiler because the compiler acts on it: `compile`
// emits no tranches for a start that is still this placeholder (a real run off
// year 9999 would overflow the date math), and the runtime validator refuses it as
// a grant date or an event's firing date, where only a real date makes sense.
//
// 9999-12-31 is the last representable date, so it is unmistakable and can't be
// stepped forward without throwing: code that forgets to check for it fails
// visibly instead of producing dates. It is also a real calendar date, so a
// calendar check alone lets it through. Anything that takes dates from a user has
// to refuse it separately, or a typed-in copy would read as a contingent start.
//
// Reading the value is fine for recognizing a placeholder or spotting a damaged
// artifact. Whether a reload replaces the start date is a different question: that
// depends on the `evt:start` entry being present, never on this value.

import type { OCFDate } from "@open-captable/ocf-types";

export const CONTINGENT_START_SENTINEL: OCFDate = "9999-12-31";

/**
 * True when `d` is the reserved contingent-start placeholder. Input boundaries
 * call this to reject a literal `9999-12-31` a user typed, which passes an
 * ordinary calendar-date check.
 */
export function isContingentStartSentinel(d: string): boolean {
  return d === CONTINGENT_START_SENTINEL;
}
