// What MCP clients are shown for a stored vesting template: a JSON Schema
// (draft-07) with a plain-English note on every field. Nothing validates against
// it. @vestlang/core decides whether a template is acceptable, and it enforces
// rules a JSON Schema can't state, such as the installment cap.
//
// It is written by hand for now, against the OCF release vestlang targets today,
// and how the tools describe the template should be reconsidered when vestlang
// moves to a newer one. The field names are checked against the OCF types at
// typecheck time (tests/template-description.types.test.ts). Where the notes say
// what a value does, they follow the engine.

import { MAX_INSTALLMENTS } from "@vestlang/vesting-math";
import {
  NUMERIC_PATTERN_SOURCE,
  PERIOD_TYPE_VALUES,
  VESTING_DAY_OF_MONTH_VALUES,
} from "@vestlang/types";

const ORDER = {
  type: "integer",
  description:
    "Position in the sequence, counting from 1. No two statements may share a number. Each schedule starts where the one before it ends; a statement held for an event does not delay the ones after it.",
} as const;

const STATEMENT_PERCENTAGE = {
  type: "string",
  pattern: NUMERIC_PATTERN_SOURCE,
  description:
    'Share of the whole grant this statement vests, as a decimal string: "0.25" is a quarter. Up to ten decimal places; not negative.',
} as const;

// Both statement shapes can name an event, but it does something different in
// each, so each adds its own description.
const EVENT_CONDITION = {
  type: "object",
  properties: {
    event_id: {
      type: "string",
      description:
        "Name of the event. Must not be empty. Names of the form evt:1 are reserved for conditions spelled out in the artifact's sidecar; use one only with a matching sidecar entry.",
    },
  },
  required: ["event_id"],
  additionalProperties: false,
} as const;

const CLIFF = {
  type: "object",
  description:
    "Optional. Nothing vests before the cliff date; a lump vests on it, and the rest is spread evenly over the installments after it. A percentage below 1 needs at least one installment after the cliff date.",
  properties: {
    length: {
      type: "integer",
      description:
        "How long after the statement's start the cliff falls, counted in the cliff's own period_type. Zero or more.",
    },
    period_type: {
      type: "string",
      enum: PERIOD_TYPE_VALUES,
      description:
        "Unit for the cliff's length. It can differ from the schedule's unit.",
    },
    percentage: {
      type: "string",
      pattern: NUMERIC_PATTERN_SOURCE,
      description:
        'Share of this statement, not of the whole grant, that vests at the cliff, as a decimal string from "0" to "1". If the statement also has an event_condition, the lump is instead whatever share of the installments has come due when the hold lifts.',
    },
  },
  required: ["length", "period_type", "percentage"],
  additionalProperties: false,
} as const;

const SCHEDULE = {
  type: "object",
  description: "The run of evenly spaced installments.",
  properties: {
    occurrences: {
      type: "integer",
      description: "Number of installments. At least 1.",
    },
    period: {
      type: "integer",
      description:
        "Gap between installments, counted in period_type. Zero or more.",
    },
    period_type: {
      type: "string",
      enum: PERIOD_TYPE_VALUES,
      description: "Unit for period.",
    },
    vesting_day_of_month: {
      type: "string",
      enum: VESTING_DAY_OF_MONTH_VALUES,
      description:
        "Optional. Which day of the month vesting dates fall on when counting in MONTHS or YEARS. A cliff counted in MONTHS or YEARS follows it too. If omitted, VESTING_START_DAY applies. It has no effect on a schedule counted in DAYS, or on that schedule's cliff.",
    },
    cliff: CLIFF,
  },
  required: ["occurrences", "period", "period_type"],
  additionalProperties: false,
} as const;

const SCHEDULED_STATEMENT = {
  type: "object",
  description:
    "A statement that vests in installments over time, optionally held until an event.",
  properties: {
    order: ORDER,
    schedule: SCHEDULE,
    event_condition: {
      ...EVENT_CONDITION,
      description:
        "Optional. Holds the whole statement until this event happens. Vesting then picks up on the event date or the cliff date, whichever is later: installments due by that date vest together on it, and the rest follow on schedule.",
    },
    percentage: STATEMENT_PERCENTAGE,
  },
  required: ["order", "schedule", "percentage"],
  additionalProperties: false,
} as const;

const MILESTONE_STATEMENT = {
  type: "object",
  description:
    "A pure milestone: a statement with no schedule. It vests in full on the event date, or where the preceding schedules end if that is later.",
  properties: {
    order: ORDER,
    event_condition: {
      ...EVENT_CONDITION,
      description: "The event that vests this statement.",
    },
    percentage: STATEMENT_PERCENTAGE,
  },
  required: ["order", "event_condition", "percentage"],
  additionalProperties: false,
} as const;

export const TEMPLATE_DESCRIPTION = {
  type: "object",
  description:
    "The stored vesting template: what vests, in what order, and on what schedule. A grant's own start and grant dates live in the artifact's runtime, not here.",
  properties: {
    object_type: {
      type: "string",
      const: "VESTING_TERMS",
      description: "Marks the object as OCF vesting terms.",
    },
    id: {
      type: "string",
      description: "Identifier for the template. Must not be empty.",
    },
    statements: {
      type: "array",
      items: { oneOf: [SCHEDULED_STATEMENT, MILESTONE_STATEMENT] },
      description: `The parts of the vesting, at least one. Each is either scheduled (it has a schedule) or a pure milestone (only an event_condition). Together they may produce at most ${MAX_INSTALLMENTS} installments, a milestone counting as one.`,
    },
    comments: {
      type: "array",
      items: { type: "string" },
      description:
        "Optional free-text notes. They have no effect on the vesting.",
    },
  },
  required: ["object_type", "id", "statements"],
  additionalProperties: false,
} as const;
