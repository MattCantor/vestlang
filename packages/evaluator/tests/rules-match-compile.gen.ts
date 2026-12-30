// A large, repeatable family of vesting programs, for tests that calculate the same
// program two ways and compare the answers.
//
// Each case is plain data: the DSL source, the grant it is evaluated for, and what
// was picked on each axis. Nothing here parses or evaluates anything, so any test
// that takes DSL can use it. The cases come from a fixed seed, so every run sees the
// same ones in the same order.
//
// Not every program fits a single template. An event that fires late, for example,
// can push one part of a chain past the point where the next would have started.
// Such cases are left in, and it is up to the test to count what it can't use.

import {
  VESTING_DAY_OF_MONTH_VALUES,
  type OCFDate,
  type ResolutionContextInput,
} from "@vestlang/types";

/** Every axis, with every value it can take. */
export const AXES = {
  shape: ["one statement", "chain of two", "chain of three"],
  period: ["days", "months", "years"],
  dayOfMonth: VESTING_DAY_OF_MONTH_VALUES,
  startDay: ["1st to 28th", "29th", "30th", "31st"],
  cliff: [
    "none",
    "months",
    "days",
    "fired event",
    "fired event with a time floor",
    "unfired event",
    "unfired event with a time floor",
  ],
  start: ["date", "fired event", "unfired event"],
  grantDate: ["before the grid", "inside the grid", "after the grid"],
  shares: ["fewer than the installments", "ordinary", "10^10 to 10^12"],
  fractions: ["terminating", "repeating"],
} as const;

export type AxisName = keyof typeof AXES;
type AxisValue<A extends AxisName> = (typeof AXES)[A][number];

/**
 * The values a case has on each axis. A chain has several when its segments differ.
 * `grantDate` is relative to the dates as written, before a cliff or the day-of-month
 * policy moves any of them. It is empty when the start is waiting on an event, because
 * there is no grid yet for the grant date to be before or after.
 */
type CaseAxes = { [A in AxisName]: readonly AxisValue<A>[] };

export interface GeneratedCase {
  dsl: string;
  context: ResolutionContextInput;
  axes: CaseAxes;
}

const SEED = 20250131;
const CASE_COUNT = 12_000;

// Mulberry32. `Math.imul` keeps every product to 32 bits, where an ordinary
// multiplication would run past what a number holds exactly and start repeating.
const randomSource = (seed: number): (() => number) => {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32;
  };
};

// How a chain divides the grant, by number of segments. Each row adds up to one.
const SPLITS: Record<
  AxisValue<"fractions">,
  Record<2 | 3, readonly (readonly string[])[]>
> = {
  terminating: {
    2: [
      ["1/2", "1/2"],
      ["1/4", "3/4"],
      ["0.4", "0.6"],
      ["5/8", "3/8"],
    ],
    3: [
      ["1/4", "1/4", "1/2"],
      ["0.2", "0.3", "0.5"],
      ["1/8", "3/8", "1/2"],
    ],
  },
  repeating: {
    2: [
      ["1/3", "2/3"],
      ["2/3", "1/3"],
      ["2/7", "5/7"],
      ["6/7", "1/7"],
    ],
    3: [
      ["1/3", "1/3", "1/3"],
      ["1/7", "2/7", "4/7"],
      ["1/4", "1/3", "5/12"],
      ["3/7", "1/3", "5/21"],
    ],
  },
};

const PERIOD_LENGTHS = {
  days: [1, 7, 10, 30, 45],
  months: [1, 2, 3, 6],
  years: [1, 2],
} as const;
const MAX_INSTALLMENTS_PER_SEGMENT = {
  days: 12,
  months: 24,
  years: 4,
} as const;
// Close enough to place dates by; nothing depends on the exact length.
const APPROXIMATE_DAYS = { days: 1, months: 30.4, years: 365 } as const;

// Months that have the day in question, one of them a leap February.
const START_MONTHS = {
  "1st to 28th": ["2024-01", "2024-02", "2025-04", "2025-12"],
  "29th": ["2024-01", "2024-02", "2025-04", "2025-12"],
  "30th": ["2024-01", "2025-04", "2025-11", "2025-12"],
  "31st": ["2024-01", "2025-08", "2025-10", "2025-12"],
} as const;

const DAY_MS = 86_400_000;
const addDays = (date: OCFDate, days: number): OCFDate =>
  new Date(Date.parse(date) + Math.round(days) * DAY_MS)
    .toISOString()
    .slice(0, 10);

export const generateCases = (): GeneratedCase[] => {
  const random = randomSource(SEED);
  /** A whole number from `low` to `high`, both included. */
  const between = (low: number, high: number): number =>
    low + Math.floor(random() * (high - low + 1));
  const pick = <T>(values: readonly T[]): T =>
    values[between(0, values.length - 1)];

  const generateCase = (): GeneratedCase => {
    const segmentCount = pick([1, 2, 3] as const);
    const fractions = segmentCount === 1 ? "terminating" : pick(AXES.fractions);
    // A lone statement with no amount takes the whole grant. Writing `1 VEST` would
    // mean one share.
    const amounts: readonly string[] =
      segmentCount === 1 ? [""] : pick(SPLITS[fractions][segmentCount]);

    const start = pick(AXES.start);
    const startDay = pick(AXES.startDay);
    const day =
      startDay === "1st to 28th"
        ? pick(["01", "15", "28"])
        : startDay.slice(0, 2);
    const startDate: OCFDate = `${pick(START_MONTHS[startDay])}-${day}`;

    const events: Record<string, OCFDate> = {};
    if (start === "fired event") events.kickoff = startDate;

    const periods: AxisValue<"period">[] = [];
    const cliffs: AxisValue<"cliff">[] = [];
    const segments: string[] = [];
    let installmentCount = 0;
    let gridDays = 0;

    amounts.forEach((amount, i) => {
      const period = pick(AXES.period);
      const every = pick(PERIOD_LENGTHS[period]);
      const occurrences = between(1, MAX_INSTALLMENTS_PER_SEGMENT[period]);
      const segmentDays = every * occurrences * APPROXIMATE_DAYS[period];

      // An unfired cliff goes on the last segment only. Earlier in a chain that has
      // started, it leaves the segments after it with no start date, and the chain
      // doesn't fit a template.
      const isLast = i === amounts.length - 1;
      const cliff = pick(
        AXES.cliff.filter((c) => isLast || !c.startsWith("unfired")),
      );
      const cliffMonths = between(1, Math.max(1, Math.ceil(segmentDays / 30)));
      const cliffEvent = `milestone${i + 1}`;
      if (cliff.startsWith("fired")) {
        // Anywhere from shortly before the segment starts to shortly after it ends.
        events[cliffEvent] = addDays(
          startDate,
          gridDays + between(-30, Math.ceil(segmentDays) + 30),
        );
      }
      const cliffClause = {
        none: "",
        months: ` CLIFF ${cliffMonths} months`,
        days: ` CLIFF ${between(1, Math.ceil(segmentDays))} days`,
        "fired event": ` CLIFF EVENT ${cliffEvent}`,
        "fired event with a time floor": ` CLIFF LATER OF (${cliffMonths} months, EVENT ${cliffEvent})`,
        "unfired event": ` CLIFF EVENT ${cliffEvent}`,
        "unfired event with a time floor": ` CLIFF LATER OF (${cliffMonths} months, EVENT ${cliffEvent})`,
      }[cliff];

      const from =
        i > 0
          ? ""
          : start === "date"
            ? ` FROM DATE ${startDate}`
            : " FROM EVENT kickoff";
      segments.push(
        `${amount} VEST${from} OVER ${every * occurrences} ${period} EVERY ${every} ${period}${cliffClause}`.trim(),
      );
      periods.push(period);
      cliffs.push(cliff);
      installmentCount += occurrences;
      gridDays += segmentDays;
    });

    // A grid that is over in a day has nothing inside it.
    const grantPosition = pick(
      AXES.grantDate.filter((g) => gridDays >= 2 || g !== "inside the grid"),
    );
    const grantDate = {
      "before the grid": () => addDays(startDate, -between(0, 400)),
      "inside the grid": () =>
        addDays(startDate, between(1, Math.floor(gridDays) - 1)),
      "after the grid": () => addDays(startDate, gridDays + between(60, 400)),
    }[grantPosition]();

    // One installment can't have fewer shares than that and still have any.
    const shares = pick(
      AXES.shares.filter(
        (s) => installmentCount > 1 || s !== "fewer than the installments",
      ),
    );
    const grantQuantity = {
      "fewer than the installments": () => between(1, installmentCount - 1),
      ordinary: () => between(1_000, 1_000_000),
      "10^10 to 10^12": () => between(10 ** 10, 10 ** 12),
    }[shares]();

    const dayOfMonth = pick(AXES.dayOfMonth);

    return {
      dsl: segments.join(" THEN "),
      context: {
        grantDate,
        grantQuantity,
        vesting_day_of_month: dayOfMonth,
        events,
      },
      axes: {
        shape: [AXES.shape[segmentCount - 1]],
        period: [...new Set(periods)],
        dayOfMonth: [dayOfMonth],
        startDay: [startDay],
        cliff: [...new Set(cliffs)],
        start: [start],
        grantDate: start === "unfired event" ? [] : [grantPosition],
        shares: [shares],
        fractions: [fractions],
      },
    };
  };

  return Array.from({ length: CASE_COUNT }, generateCase);
};
