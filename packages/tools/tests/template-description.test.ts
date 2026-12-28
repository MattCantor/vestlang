import { describe, expect, it } from "vitest";
import { z } from "zod";
import { validateVestingScheduleTemplate } from "@vestlang/core";
import type { OCFVestingTermsV2 } from "@vestlang/types";
import { PERSISTED_ARTIFACT } from "../src/artifact-schema.js";
import { TEMPLATE_DESCRIPTION } from "../src/template-description.js";

// The description is only a picture of the template, so nothing would break if it
// were wrong. These tests hold it to what core accepts: start from a valid template
// with every field filled in, change one field at a time, and see whether core
// reacts the way the description says it should.

type Path = (string | number)[];

interface ObjectSchema {
  type: "object";
  description?: string;
  properties: Record<string, PropertySchema>;
  required: readonly string[];
  additionalProperties: boolean;
}
interface PropertySchema {
  type: string;
  description?: string;
  properties?: ObjectSchema["properties"];
  items?: { type?: string; oneOf?: readonly ObjectSchema[] };
}

const FULL_TEMPLATE = {
  object_type: "VESTING_TERMS",
  id: "t",
  comments: ["a note"],
  statements: [
    {
      order: 1,
      schedule: {
        occurrences: 48,
        period: 1,
        period_type: "MONTHS",
        vesting_day_of_month: "FIRST_DAY_OF_MONTH",
        cliff: { length: 12, period_type: "MONTHS", percentage: "0.25" },
      },
      percentage: "0.5",
    },
    {
      order: 2,
      schedule: { occurrences: 4, period: 3, period_type: "MONTHS" },
      event_condition: { event_id: "ipo" },
      percentage: "0.25",
    },
    {
      order: 3,
      event_condition: { event_id: "acquisition" },
      percentage: "0.25",
    },
  ],
};

const [SCHEDULED, MILESTONE] =
  TEMPLATE_DESCRIPTION.properties.statements.items.oneOf;

interface DescribedObject {
  name: string;
  schema: ObjectSchema;
  /** Where the fixture has one of these. */
  at: Path;
}

// The first statement has no event condition, so that one field of a scheduled
// statement is looked up on the second.
const holderOf = (name: string, key: string, at: Path): Path =>
  name === "scheduled" && key === "event_condition" ? ["statements", 1] : at;

// Every object reachable from `schema`. An array's items are found by the statement
// shape they describe, since the fixture holds one of each.
function describedObjects(
  schema: ObjectSchema,
  name: string,
  at: Path,
): DescribedObject[] {
  const found: DescribedObject[] = [{ name, schema, at }];
  for (const [key, property] of Object.entries(schema.properties)) {
    if (property.properties) {
      found.push(
        ...describedObjects(property as ObjectSchema, `${name}.${key}`, [
          ...holderOf(name, key, at),
          key,
        ]),
      );
    }
    for (const arm of property.items?.oneOf ?? []) {
      const scheduled = "schedule" in arm.properties;
      found.push(
        ...describedObjects(arm, scheduled ? "scheduled" : "milestone", [
          ...at,
          key,
          scheduled ? 0 : 2,
        ]),
      );
    }
  }
  return found;
}

const OBJECTS = describedObjects(TEMPLATE_DESCRIPTION, "template", []);

const FIELDS = OBJECTS.flatMap(({ name, schema, at }) =>
  Object.entries(schema.properties).map(([key, property]) => ({
    field: `${name}.${key}`,
    key,
    at: holderOf(name, key, at),
    property,
    required: schema.required.includes(key),
  })),
);

type Json = Record<string | number, unknown>;

/** The full template with `edit` applied to the object at `path`. */
const edited = (path: Path, edit: (target: Json) => void): Json => {
  const copy = structuredClone(FULL_TEMPLATE) as Json;
  edit(path.reduce<Json>((node, step) => node[step] as Json, copy));
  return copy;
};

const accepts = (template: unknown) =>
  validateVestingScheduleTemplate(template as OCFVestingTermsV2)
    .structurallyValid;

const jsonType = (value: unknown): string => {
  if (value === null) return "null";
  if (Array.isArray(value)) return "array";
  return Number.isInteger(value) ? "integer" : typeof value;
};

// One value of each JSON type, chosen so that a field really of that type would
// usually take it: "1" is a fine percentage, 1 a fine count.
const SAMPLES = ["1", 1, 1.5, true, null, [], {}];

describe("the template description, checked against core", () => {
  it("covers every object in the template", () => {
    expect(OBJECTS.map((o) => o.name).sort()).toEqual([
      "milestone",
      "milestone.event_condition",
      "scheduled",
      "scheduled.event_condition",
      "scheduled.schedule",
      "scheduled.schedule.cliff",
      "template",
    ]);
  });

  it("starts from a template core accepts", () => {
    expect(accepts(FULL_TEMPLATE)).toBe(true);
  });

  it.each(OBJECTS)("$name allows no other field", ({ schema, at }) => {
    expect(schema.additionalProperties).toBe(false);
    expect(accepts(edited(at, (o) => (o.unheard_of = 1)))).toBe(false);
  });

  it.each(FIELDS)(
    "$field is required or optional as described (required: $required)",
    ({ key, at, required }) => {
      const without = edited(at, (o) => {
        expect(o).toHaveProperty(key);
        delete o[key];
      });
      expect(accepts(without)).toBe(!required);
    },
  );

  it.each(FIELDS)("$field has the described type", ({ key, at, property }) => {
    edited(at, (o) => expect(jsonType(o[key])).toBe(property.type));
    for (const sample of SAMPLES) {
      if (jsonType(sample) === property.type) continue;
      expect(
        accepts(edited(at, (o) => (o[key] = sample))),
        JSON.stringify(sample),
      ).toBe(false);
    }
  });

  it("a gated schedule without its schedule is still a valid milestone", () => {
    expect(accepts(edited(["statements", 1], (s) => delete s.schedule))).toBe(
      true,
    );
  });

  it("tells the two statement shapes apart by their schedule", () => {
    expect([...SCHEDULED.required].sort()).toEqual([
      "order",
      "percentage",
      "schedule",
    ]);
    expect([...MILESTONE.required].sort()).toEqual([
      "event_condition",
      "order",
      "percentage",
    ]);
    expect(MILESTONE.properties).not.toHaveProperty("schedule");
  });
});

describe("the published input schema", () => {
  const published = z.toJSONSchema(PERSISTED_ARTIFACT, {
    target: "draft-7",
    io: "input",
  });

  it("requires a template", () => {
    expect(published.required).toContain("template");
  });

  it("carries the description exactly as written", () => {
    expect(published.properties?.template).toStrictEqual(TEMPLATE_DESCRIPTION);
  });

  it("explains the template and every field in it", () => {
    expect(TEMPLATE_DESCRIPTION.description.trim()).toBeTruthy();
    for (const { field, property } of FIELDS) {
      expect(property.description?.trim(), field).toBeTruthy();
    }
  });
});
