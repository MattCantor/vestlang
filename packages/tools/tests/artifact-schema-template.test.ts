import { describe, expect, it } from "vitest";
import { validateVestingScheduleTemplate } from "@vestlang/core";
import { PERSISTED_ARTIFACT } from "../src/artifact-schema.js";

// The template's rules belong to core and are tested there. These check that the
// tool passes core's answer on whole: every error, at the right place, and nothing
// extra.

const cliff = { length: 12, period_type: "MONTHS", percentage: "0.25" };
const statement = {
  order: 1,
  schedule: { occurrences: 48, period: 1, period_type: "MONTHS", cliff },
  percentage: "1",
};
const template = {
  object_type: "VESTING_TERMS",
  id: "t",
  comments: ["standard four-year grant"],
  statements: [statement],
};
const runtime = { startDate: "2025-01-01" };

const withCliff = (over: Record<string, unknown>) => ({
  ...template,
  statements: [
    {
      ...statement,
      schedule: { ...statement.schedule, cliff: { ...cliff, ...over } },
    },
  ],
});

const issuesOf = (artifact: unknown) => {
  const result = PERSISTED_ARTIFACT.safeParse(artifact);
  return (result.error?.issues ?? []).map(({ path, message }) => ({
    path,
    message,
  }));
};

describe("errors on a stored template", () => {
  it.each([
    [
      "a cliff percentage above 1",
      withCliff({ percentage: "1.5" }),
      ["template", "statements", 0, "schedule", "cliff", "percentage"],
      "must be in the closed interval [0, 1]",
    ],
    [
      "an unknown key in a cliff",
      withCliff({ x: 1 }),
      ["template", "statements", 0, "schedule", "cliff", "x"],
      "is not a recognized field",
    ],
    [
      "an unknown key on the template",
      { ...template, x: 1 },
      ["template", "x"],
      "is not a recognized field",
    ],
    [
      "an unknown key that looks like a number",
      { ...template, "0": 1 },
      ["template", "0"],
      "is not a recognized field",
    ],
    ["a template that isn't an object", "nope", ["template"], "Invalid input"],
  ])("point at %s", (_what, bad, path, message) => {
    expect(issuesOf({ template: bad, runtime })).toEqual([{ path, message }]);
  });

  it("report a missing template once", () => {
    expect(issuesOf({ runtime })).toEqual([
      { path: ["template"], message: "Invalid input" },
    ]);
  });

  it("report each of two separate faults", () => {
    const bad = {
      ...template,
      id: 7,
      statements: [statement, { ...statement, order: 0 }],
    };
    expect(issuesOf({ template: bad, runtime })).toEqual([
      { path: ["template", "id"], message: "must be a non-empty string" },
      {
        path: ["template", "statements", 1, "order"],
        message: "must be an integer >= 1",
      },
    ]);
    expect(
      validateVestingScheduleTemplate(
        bad as unknown as Parameters<typeof validateVestingScheduleTemplate>[0],
      ).errors,
    ).toHaveLength(2);
  });
});

it("an accepted template comes back unchanged", () => {
  const before = structuredClone(template);
  expect(PERSISTED_ARTIFACT.parse({ template, runtime }).template).toEqual(
    before,
  );
});

// Each schedule carries its own policy, as vesting_day_of_month.
it("refuses a day-of-month policy on the runtime", () => {
  const result = PERSISTED_ARTIFACT.safeParse({
    template,
    runtime: { ...runtime, vestingDayOfMonth: "LAST_DAY_OF_MONTH" },
  });
  expect(result.error?.issues).toMatchObject([
    {
      code: "unrecognized_keys",
      path: ["runtime"],
      keys: ["vestingDayOfMonth"],
    },
  ]);
});
