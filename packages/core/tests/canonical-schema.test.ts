import { describe, it, expect } from "vitest";
import { TEMPLATE, zodIssuesToValidationErrors } from "../src/canonical-schema";
import {
  installmentCapMessage,
  MAX_INSTALLMENTS,
} from "@vestlang/vesting-math";

// Run a template through the shared schema and the adapter, the way core does.
const validate = (t: unknown) => {
  const result = TEMPLATE.safeParse(t);
  if (result.success) return { valid: true, errors: [] as const };
  return {
    valid: false,
    errors: zodIssuesToValidationErrors(result.error.issues, t),
  };
};

const pathsOf = (errors: ReadonlyArray<{ path: string }>) =>
  errors.map((e) => e.path);

const scheduledStatement = (over: Record<string, unknown> = {}) => ({
  order: 1,
  schedule: { occurrences: 4, period: 1, period_type: "MONTHS" },
  percentage: "1",
  ...over,
});

const tmpl = (statements: unknown[]) => ({
  object_type: "VESTING_TERMS",
  id: "t",
  statements,
});

describe("zodIssuesToValidationErrors — the union adapter", () => {
  it("recovers a deep path in the scheduled arm (cliff.length)", () => {
    const { valid, errors } = validate(
      tmpl([
        scheduledStatement({
          schedule: {
            occurrences: 4,
            period: 1,
            period_type: "MONTHS",
            cliff: { length: -1, period_type: "MONTHS", percentage: "0.25" },
          },
        }),
      ]),
    );
    expect(valid).toBe(false);
    expect(pathsOf(errors)).toContain("statements[0].schedule.cliff.length");
    expect(errors).toContainEqual({
      path: "statements[0].schedule.cliff.length",
      message: "must be an integer >= 0",
    });
  });

  it("recovers schedule.period_type and the statement percentage path", () => {
    const { errors } = validate(
      tmpl([
        scheduledStatement({
          schedule: { occurrences: 1, period: 1, period_type: "WEEKS" },
        }),
      ]),
    );
    expect(pathsOf(errors)).toContain("statements[0].schedule.period_type");
  });

  it("recovers the cliff percentage path in the scheduled arm", () => {
    const { errors } = validate(
      tmpl([
        scheduledStatement({
          schedule: {
            occurrences: 4,
            period: 1,
            period_type: "MONTHS",
            cliff: { length: 2, period_type: "MONTHS", percentage: "1.5" },
          },
        }),
      ]),
    );
    expect(errors).toContainEqual({
      path: "statements[0].schedule.cliff.percentage",
      message: "must be in the closed interval [0, 1]",
    });
  });

  it("selects the milestone arm when there is no schedule (recovers .percentage)", () => {
    // A milestone (no `schedule` key) with a bad percentage collapses to an
    // invalid_union: arm 0 trips on the missing schedule, arm 1 on the percentage.
    // Picking the arm by `schedule` absence yields the clean percentage path.
    const { valid, errors } = validate(
      tmpl([
        {
          order: 1,
          percentage: "1.5e-3",
          event_condition: { event_id: "ipo" },
        },
      ]),
    );
    expect(valid).toBe(false);
    expect(pathsOf(errors)).toContain("statements[0].percentage");
    expect(errors).toContainEqual({
      path: "statements[0].percentage",
      message: "must be an OCF Numeric string",
    });
  });

  it("recovers event_condition.event_id in the milestone arm", () => {
    // A milestone with an empty event_id is matched cleanly to the milestone arm,
    // so its deep path surfaces directly (no union to unpack).
    const { errors } = validate(
      tmpl([{ order: 1, percentage: "1", event_condition: { event_id: "" } }]),
    );
    expect(errors).toContainEqual({
      path: "statements[0].event_condition.event_id",
      message: "must be a non-empty string",
    });
  });

  it("emits the neither-corner message at the statement path, with no sub-walk", () => {
    const { valid, errors } = validate(tmpl([{ order: 1, percentage: "1" }]));
    expect(valid).toBe(false);
    expect(errors).toEqual([
      {
        path: "statements[0]",
        message: "must carry a schedule, an event_condition, or both",
      },
    ]);
  });

  it("prefixes the correct index when the bad statement is not first", () => {
    const { errors } = validate(
      tmpl([
        scheduledStatement({ order: 1 }),
        { order: 2, percentage: "1" }, // neither-corner at index 1
      ]),
    );
    expect(errors).toContainEqual({
      path: "statements[1]",
      message: "must carry a schedule, an event_condition, or both",
    });
  });
});

describe("zodIssuesToValidationErrors — arm selection in isolation", () => {
  // Drive the adapter directly with a synthetic invalid_union issue so arm
  // selection is exercised without depending on how zod happens to order arms.
  const unionIssue = {
    code: "invalid_union" as const,
    message: "Invalid input",
    path: ["statements", 0] as const,
    errors: [
      // arm 0 (scheduled): a deep schedule issue
      [
        {
          code: "custom",
          message: "must be an integer >= 0",
          path: ["schedule", "cliff", "length"],
        },
      ],
      // arm 1 (milestone): a percentage issue
      [{ code: "custom", message: "must be >= 0", path: ["percentage"] }],
    ],
  };

  it("walks the scheduled arm (arm 0) when the input has a schedule key", () => {
    const errors = zodIssuesToValidationErrors([unionIssue], {
      statements: [{ schedule: {} }],
    });
    expect(errors).toEqual([
      {
        path: "statements[0].schedule.cliff.length",
        message: "must be an integer >= 0",
      },
    ]);
  });

  it("walks the milestone arm (arm 1) when the input has no schedule key", () => {
    const errors = zodIssuesToValidationErrors([unionIssue], {
      statements: [{ event_condition: { event_id: "ipo" } }],
    });
    expect(errors).toEqual([
      { path: "statements[0].percentage", message: "must be >= 0" },
    ]);
  });

  it("short-circuits to the neither-corner before any sub-walk", () => {
    const errors = zodIssuesToValidationErrors([unionIssue], {
      statements: [{ order: 1, percentage: "1" }],
    });
    expect(errors).toEqual([
      {
        path: "statements[0]",
        message: "must carry a schedule, an event_condition, or both",
      },
    ]);
  });

  it("passes non-union issues through by formatting their path", () => {
    const errors = zodIssuesToValidationErrors(
      [
        { code: "custom", message: "must be a non-empty string", path: ["id"] },
        {
          code: "custom",
          message: "must be a non-empty array",
          path: ["statements"],
        },
      ],
      {},
    );
    expect(errors).toEqual([
      { path: "id", message: "must be a non-empty string" },
      { path: "statements", message: "must be a non-empty array" },
    ]);
  });
});

describe("shared schema — wire-input corners", () => {
  // A hand-edited artifact can carry a wrong-typed scalar (a quoted number, a
  // numeric string field). The legacy message must survive the type mismatch,
  // not degrade to a generic "Invalid input".
  it("keeps the integer message when a number field is wrong-typed", () => {
    const { errors } = validate(tmpl([scheduledStatement({ order: "x" })]));
    expect(errors).toContainEqual({
      path: "statements[0].order",
      message: "must be an integer >= 1",
    });
  });

  it("keeps the Numeric message when a percentage is not a string", () => {
    const { errors } = validate(
      tmpl([scheduledStatement({ percentage: 0.5 })]),
    );
    expect(errors).toContainEqual({
      path: "statements[0].percentage",
      message: "must be an OCF Numeric string",
    });
  });

  it("keeps the id message when id is wrong-typed", () => {
    const { errors } = validate({
      object_type: "VESTING_TERMS",
      id: 7,
      statements: [scheduledStatement()],
    });
    expect(errors).toContainEqual({
      path: "id",
      message: "must be a non-empty string",
    });
  });

  // The OCF VESTING_TERMS tag is required: a template lacking object_type is
  // rejected, with the custom message at the object_type path. Every other fixture
  // carries the tag, so this is the only case exercising that rejection.
  it("rejects a template missing object_type", () => {
    const { valid, errors } = validate({
      id: "t",
      statements: [scheduledStatement()],
    });
    expect(valid).toBe(false);
    expect(errors).toContainEqual({
      path: "object_type",
      message: 'must be the literal "VESTING_TERMS"',
    });
  });

  // The OCF v2 segment carries an optional vesting_day_of_month policy. The schema
  // takes OCF's four and nothing else, a bare day number included.
  const withPolicy = (vesting_day_of_month: string) =>
    tmpl([
      scheduledStatement({
        schedule: {
          occurrences: 48,
          period: 1,
          period_type: "MONTHS",
          vesting_day_of_month,
        },
      }),
    ]);

  it.each([
    "VESTING_START_DAY",
    "FIRST_DAY_OF_MONTH",
    "LAST_DAY_OF_MONTH",
    "VESTING_START_DAY_MINUS_ONE",
  ])("accepts the day-of-month policy %s", (policy) => {
    expect(validate(withPolicy(policy)).valid).toBe(true);
  });

  it.each(["SECOND_TUESDAY", "15"])(
    "rejects %j as a day-of-month policy",
    (policy) => {
      const { valid, errors } = validate(withPolicy(policy));
      expect(valid).toBe(false);
      expect(errors.map((e) => e.path)).toEqual([
        "statements[0].schedule.vesting_day_of_month",
      ]);
    },
  );

  // A non-object array element is named for what it is, not blamed on a missing
  // schedule/event the way the bare neither-corner check would.
  it("names a non-object statement element", () => {
    const { errors } = validate(tmpl(["nope"]));
    expect(errors).toContainEqual({
      path: "statements[0]",
      message: "must be an object",
    });
  });
});

describe("rules on an otherwise well-formed template", () => {
  const schedule = { occurrences: 4, period: 1, period_type: "MONTHS" };

  it("accepts a plain scheduled template", () => {
    expect(validate(tmpl([scheduledStatement()])).valid).toBe(true);
  });

  it.each([
    [
      "an empty id",
      { ...tmpl([scheduledStatement()]), id: "" },
      "id",
      "must be a non-empty string",
    ],
    [
      "an empty statement list",
      tmpl([]),
      "statements",
      "must be a non-empty array",
    ],
    [
      "a percentage too large to hold exactly",
      tmpl([scheduledStatement({ percentage: "99999999999999999999" })]),
      "statements[0].percentage",
      "is too large to represent exactly",
    ],
    [
      "a negative percentage",
      tmpl([scheduledStatement({ percentage: "-0.5" })]),
      "statements[0].percentage",
      "must be >= 0",
    ],
    [
      "a schedule with no occurrences",
      tmpl([scheduledStatement({ schedule: { ...schedule, occurrences: 0 } })]),
      "statements[0].schedule.occurrences",
      "must be an integer >= 1",
    ],
    [
      "two statements with the same order",
      tmpl([
        scheduledStatement({ percentage: "0.5" }),
        scheduledStatement({ percentage: "0.5" }),
      ]),
      "statements",
      "duplicate order 1 at indices [0, 1]",
    ],
    [
      "more installments than the cap",
      tmpl([
        scheduledStatement({
          schedule: { ...schedule, occurrences: MAX_INSTALLMENTS + 1 },
        }),
      ]),
      "statements",
      installmentCapMessage(MAX_INSTALLMENTS + 1),
    ],
  ])("rejects %s", (_what, template, path, message) => {
    expect(validate(template)).toEqual({
      valid: false,
      errors: [{ path, message }],
    });
  });
});

describe("unrecognized keys are named in the error path", () => {
  const unrecognized = (path: string) => ({
    path,
    message: "is not a recognized field",
  });
  const milestone = (over: Record<string, unknown> = {}) => ({
    order: 1,
    percentage: "1",
    event_condition: { event_id: "ipo" },
    ...over,
  });
  const grid = { occurrences: 4, period: 1, period_type: "MONTHS" };
  const cliff = { length: 2, period_type: "MONTHS", percentage: "0.5" };

  it("gives one error per unknown key at the root", () => {
    const { errors } = validate({
      ...tmpl([scheduledStatement()]),
      coments: ["typo"],
      note: "x",
    });
    expect(errors).toEqual([unrecognized("coments"), unrecognized("note")]);
  });

  it.each([
    [
      "a scheduled statement",
      scheduledStatement({ note: "x" }),
      "statements[0].note",
    ],
    ["a milestone statement", milestone({ note: "x" }), "statements[0].note"],
    [
      "a schedule",
      scheduledStatement({ schedule: { ...grid, note: "x" } }),
      "statements[0].schedule.note",
    ],
    [
      "a cliff",
      scheduledStatement({
        schedule: { ...grid, cliff: { ...cliff, note: "x" } },
      }),
      "statements[0].schedule.cliff.note",
    ],
    [
      "a milestone's event_condition",
      milestone({ event_condition: { event_id: "ipo", note: "x" } }),
      "statements[0].event_condition.note",
    ],
    [
      "a scheduled statement's event_condition",
      scheduledStatement({ event_condition: { event_id: "ipo", note: "x" } }),
      "statements[0].event_condition.note",
    ],
  ])("names an unknown key on %s", (_where, statement, path) => {
    expect(validate(tmpl([statement])).errors).toEqual([unrecognized(path)]);
  });

  it("gives one error per unknown key inside a statement, at the right index", () => {
    const { errors } = validate(
      tmpl([
        scheduledStatement(),
        scheduledStatement({ order: 2, note: "x", comments: ["y"] }),
      ]),
    );
    expect(errors).toEqual([
      unrecognized("statements[1].note"),
      unrecognized("statements[1].comments"),
    ]);
  });
});
