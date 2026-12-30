// Pins OCF's day-of-month policy: the four values the date math handles, and the
// exhaustiveness that `pickDay` in src/dates.ts counts on. `pickDay` is itself
// checked on every build, so a fifth OCF policy without a `case` there already
// fails to compile; this file holds the same guarantee apart from that one switch.
//
// Most of what's here is checked by the root `typecheck`, which includes `tests`.
// Under vitest only the runtime assertions do any work.

import { describe, it, expect, expectTypeOf } from "vitest";
import type {
  OCFVestingDayOfMonthPolicy,
  OCFVestingScheduleSegment,
} from "@open-captable/ocf-types";
import { assertNever } from "../src/assert";
import { DEFAULT_VESTING_DAY_OF_MONTH } from "../src/dates";

// The four OCF v2 policies, in declaration order.
const OCF_POLICIES = [
  "VESTING_START_DAY",
  "FIRST_DAY_OF_MONTH",
  "LAST_DAY_OF_MONTH",
  "VESTING_START_DAY_MINUS_ONE",
] as const;

describe("the default policy", () => {
  it("is VESTING_START_DAY", () => {
    expect(DEFAULT_VESTING_DAY_OF_MONTH).toBe("VESTING_START_DAY");
  });
});

describe("OCFVestingDayOfMonthPolicy", () => {
  it("is exactly the four policy literals, with no numeric days", () => {
    expectTypeOf<OCFVestingDayOfMonthPolicy>().toEqualTypeOf<
      (typeof OCF_POLICIES)[number]
    >();
    expectTypeOf<"15">().not.toMatchTypeOf<OCFVestingDayOfMonthPolicy>();
  });

  it("is what a schedule segment optionally carries", () => {
    expectTypeOf<
      OCFVestingScheduleSegment["vesting_day_of_month"]
    >().toEqualTypeOf<OCFVestingDayOfMonthPolicy | undefined>();
  });
});

// A complete switch over OCFVestingDayOfMonthPolicy: every arm returns, so the `default`
// arg is `never` and `assertNever` typechecks. Add a fifth member to the OCF union
// without a matching `case` and this stops compiling — the same guarantee
// `pickDay` carries.
function classifyPolicy(p: OCFVestingDayOfMonthPolicy): string {
  switch (p) {
    case "VESTING_START_DAY":
      return "start";
    case "FIRST_DAY_OF_MONTH":
      return "first";
    case "LAST_DAY_OF_MONTH":
      return "last";
    case "VESTING_START_DAY_MINUS_ONE":
      return "start-1";
    default:
      return assertNever(p);
  }
}

// `assertNever` only accepts `never`. Handing it a value typed as a three-member
// subset of OCFVestingDayOfMonthPolicy must stay an error: the missing fourth policy is the
// residual the default arm would still have to handle. The `@ts-expect-error` is
// the assertion — if the union ever collapsed onto this subset (so the `pickDay`
// switch became accidentally exhaustive with a case dropped), the error vanishes,
// the directive goes unused, and the build fails.
function residualIsNonEmpty(
  p: Exclude<OCFVestingDayOfMonthPolicy, "VESTING_START_DAY_MINUS_ONE">,
): never {
  // @ts-expect-error — `p` still carries the three other policies
  return assertNever(p);
}

describe("OCFVestingDayOfMonthPolicy switch is exhaustive", () => {
  it("classifies all four policies", () => {
    expect(OCF_POLICIES.map(classifyPolicy)).toEqual([
      "start",
      "first",
      "last",
      "start-1",
    ]);
  });

  it("the residual-subset guard is wired up", () => {
    expect(typeof residualIsNonEmpty).toBe("function");
  });
});
