// The template description shown to clients is written by hand, so this holds its
// field names to the OCF types: a field either side has and the other lacks fails
// typecheck.

import { describe, expectTypeOf, it } from "vitest";
import type { OCFVestingStatement } from "@vestlang/core";
import type {
  OCFVestingScheduleCliff,
  OCFVestingScheduleSegment,
  OCFVestingTermsV2,
} from "@vestlang/types";
import type { TEMPLATE_DESCRIPTION } from "../src/template-description.js";

type ScheduledStatement = Extract<OCFVestingStatement, { schedule: unknown }>;
type MilestoneStatement = Exclude<OCFVestingStatement, ScheduledStatement>;
type EventCondition = MilestoneStatement["event_condition"];

type Template = typeof TEMPLATE_DESCRIPTION;
type Arms = Template["properties"]["statements"]["items"]["oneOf"];
type Scheduled = Arms[0];
type Milestone = Arms[1];
type Schedule = Scheduled["properties"]["schedule"];

type Fields<T extends { properties: object }> = keyof T["properties"];

describe("the template description names exactly OCF's fields", () => {
  it("on the template", () => {
    expectTypeOf<Fields<Template>>().toEqualTypeOf<keyof OCFVestingTermsV2>();
  });

  it("on a scheduled statement", () => {
    expectTypeOf<Fields<Scheduled>>().toEqualTypeOf<keyof ScheduledStatement>();
  });

  it("on a milestone statement", () => {
    expectTypeOf<Fields<Milestone>>().toEqualTypeOf<keyof MilestoneStatement>();
  });

  it("on a schedule", () => {
    expectTypeOf<Fields<Schedule>>().toEqualTypeOf<
      keyof OCFVestingScheduleSegment
    >();
  });

  it("on a cliff", () => {
    expectTypeOf<Fields<Schedule["properties"]["cliff"]>>().toEqualTypeOf<
      keyof OCFVestingScheduleCliff
    >();
  });

  it("on an event condition", () => {
    expectTypeOf<
      Fields<Milestone["properties"]["event_condition"]>
    >().toEqualTypeOf<keyof EventCondition>();
  });
});
