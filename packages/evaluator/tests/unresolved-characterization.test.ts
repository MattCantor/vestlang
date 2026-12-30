// What the evaluator lists, row by row, for the part of a grant it can't date yet:
// the start hasn't happened, the cliff is waiting on an event, or one of them can
// never happen. Each case is a whole program run through `evaluateProgram`, and the
// expected list is every installment it returns, in order, typed out by hand.
//
// These record what the code does, oddities included. Share counts are picked not to
// divide evenly, so a share landing on the wrong row shows up.

import { describe, it, expect } from "vitest";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import type {
  Installment,
  OCFDate,
  ResolutionContextInput,
} from "@vestlang/types";
import { evaluateProgram } from "../src/index";

// Unless a case says otherwise: granted on New Year's Day 2025, nothing has fired,
// and installments land on the start's own day of the month.
const installments = (
  program: string,
  context: Pick<ResolutionContextInput, "grantQuantity"> &
    Partial<ResolutionContextInput>,
): Installment[] =>
  evaluateProgram(normalizeProgram(parse(program)), {
    grantDate: "2025-01-01",
    events: {},
    vesting_day_of_month: "VESTING_START_DAY",
    ...context,
  }).resolvesTo.installments;

// Shorthand for the five kinds of row, so each fits on a line. They only wrap what
// they're given: a `floor` is on the row if the case wrote one, and absent if not.
const vests = (row: { amount: number; date: OCFDate }): Installment => ({
  state: "RESOLVED",
  ...row,
});

const held = ({
  amount,
  ...when
}: {
  amount: number;
  date: OCFDate;
  floor?: OCFDate;
}): Installment => ({
  state: "UNRESOLVED",
  amount,
  symbolicDate: { type: "UNRESOLVED_CLIFF", ...when },
});

const afterStart = ({
  amount,
  ...when
}: {
  amount: number;
  steps: number;
  unit: "MONTHS" | "DAYS";
}): Installment => ({
  state: "UNRESOLVED",
  amount,
  symbolicDate: { type: "START_PLUS", ...when },
});

const undated = (row: { amount: number }): Installment => ({
  state: "UNRESOLVED",
  ...row,
  symbolicDate: { type: "UNRESOLVED_VESTING_START" },
});

const impossible = (row: { amount: number }): Installment => ({
  state: "IMPOSSIBLE",
  ...row,
});

describe("the start has no date", () => {
  it("impossible start: the whole grant is one impossible row", () => {
    // June can't come before January, so the four months are never laid out.
    expect(
      installments(
        "VEST FROM DATE 2025-06-01 BEFORE DATE 2025-01-01 OVER 4 months EVERY 1 month",
        { grantQuantity: 10 },
      ),
    ).toStrictEqual([impossible({ amount: 10 })]);
  });

  it("event start: the whole grant is one undated row", () => {
    expect(
      installments("VEST FROM EVENT ipo OVER 4 months EVERY 1 month", {
        grantQuantity: 10,
      }),
    ).toStrictEqual([undated({ amount: 10 })]);
  });

  it("THEN tail behind an event start: one undated row per segment", () => {
    // 30% and 70% of 11 shares. The odd share goes to the tail.
    expect(
      installments(
        "0.3 VEST FROM EVENT ipo OVER 3 months EVERY 1 month " +
          "THEN 0.7 VEST OVER 4 months EVERY 1 month",
        { grantQuantity: 11 },
      ),
    ).toStrictEqual([undated({ amount: 3 }), undated({ amount: 8 })]);
  });

  it("THEN tail behind a held cliff: dated rows for the head, one undated row for the tail", () => {
    // The head knows its dates and is only waiting on its cliff. The tail can't
    // begin until that cliff clears, so it gets no dates of its own.
    expect(
      installments(
        "0.5 VEST FROM DATE 2025-01-01 OVER 4 months EVERY 1 month CLIFF EVENT ipo " +
          "THEN 0.5 VEST OVER 4 months EVERY 1 month",
        { grantQuantity: 21 },
      ),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-02-01" }),
      held({ amount: 3, date: "2025-03-01" }),
      held({ amount: 2, date: "2025-04-01" }),
      held({ amount: 3, date: "2025-05-01" }),
      undated({ amount: 11 }),
    ]);
  });
});

// The later of a known date and an event: the date is settled, the event isn't. The
// rows are counted from whatever the start turns out to be.
describe("the start is half settled", () => {
  const FROM = "VEST FROM LATER OF(DATE 2026-01-01, EVENT ipo) ";

  it("start + N, monthly", () => {
    expect(
      installments(FROM + "OVER 4 months EVERY 1 month", { grantQuantity: 10 }),
    ).toStrictEqual([
      afterStart({ amount: 2, steps: 1, unit: "MONTHS" }),
      afterStart({ amount: 3, steps: 2, unit: "MONTHS" }),
      afterStart({ amount: 2, steps: 3, unit: "MONTHS" }),
      afterStart({ amount: 3, steps: 4, unit: "MONTHS" }),
    ]);
  });

  it("start + N, yearly: counted in months, twelve at a time", () => {
    expect(
      installments(FROM + "OVER 4 years EVERY 1 year", { grantQuantity: 10 }),
    ).toStrictEqual([
      afterStart({ amount: 2, steps: 12, unit: "MONTHS" }),
      afterStart({ amount: 3, steps: 24, unit: "MONTHS" }),
      afterStart({ amount: 2, steps: 36, unit: "MONTHS" }),
      afterStart({ amount: 3, steps: 48, unit: "MONTHS" }),
    ]);
  });

  it("start + N, every 14 days", () => {
    expect(
      installments(FROM + "OVER 56 days EVERY 14 days", { grantQuantity: 10 }),
    ).toStrictEqual([
      afterStart({ amount: 2, steps: 14, unit: "DAYS" }),
      afterStart({ amount: 3, steps: 28, unit: "DAYS" }),
      afterStart({ amount: 2, steps: 42, unit: "DAYS" }),
      afterStart({ amount: 3, steps: 56, unit: "DAYS" }),
    ]);
  });

  it("start + N, fewer shares than installments", () => {
    // Two shares, four months. The months that get nothing are still listed.
    expect(
      installments(FROM + "OVER 4 months EVERY 1 month", { grantQuantity: 2 }),
    ).toStrictEqual([
      afterStart({ amount: 0, steps: 1, unit: "MONTHS" }),
      afterStart({ amount: 1, steps: 2, unit: "MONTHS" }),
      afterStart({ amount: 0, steps: 3, unit: "MONTHS" }),
      afterStart({ amount: 1, steps: 4, unit: "MONTHS" }),
    ]);
  });
});

// A June cliff that has to fall before March. The start is fine, so the installments
// are split up as usual, but none of them can vest and the rows carry no dates.
describe("the cliff can never be met", () => {
  const CLIFF = " CLIFF DATE 2025-06-01 BEFORE DATE 2025-03-01";
  const MONTHLY =
    "VEST FROM DATE 2025-01-01 OVER 4 months EVERY 1 month" + CLIFF;

  it("impossible cliff, monthly", () => {
    expect(installments(MONTHLY, { grantQuantity: 10 })).toStrictEqual([
      impossible({ amount: 2 }),
      impossible({ amount: 3 }),
      impossible({ amount: 2 }),
      impossible({ amount: 3 }),
    ]);
  });

  it("impossible cliff, monthly, granted partway through", () => {
    // February and March are behind a mid-March grant, so they merge: 2 + 3.
    expect(
      installments(MONTHLY, { grantQuantity: 10, grantDate: "2025-03-15" }),
    ).toStrictEqual([
      impossible({ amount: 5 }),
      impossible({ amount: 2 }),
      impossible({ amount: 3 }),
    ]);
  });

  it("impossible cliff, every 10 days, granted partway through", () => {
    // Jan 11 and Jan 21 merge; Jan 31 and Feb 10 are still ahead of the grant.
    expect(
      installments(
        "VEST FROM DATE 2025-01-01 OVER 40 days EVERY 10 days" + CLIFF,
        { grantQuantity: 10, grantDate: "2025-01-25" },
      ),
    ).toStrictEqual([
      impossible({ amount: 5 }),
      impossible({ amount: 2 }),
      impossible({ amount: 3 }),
    ]);
  });
});

describe("the cliff is waiting on an event", () => {
  const MONTHLY =
    "VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month CLIFF EVENT ipo";
  const FORTNIGHTLY =
    "VEST FROM DATE 2025-01-15 OVER 56 days EVERY 14 days CLIFF EVENT ipo";
  const TWO_MONTHS_AND_IPO =
    "VEST FROM DATE 2025-01-15 OVER 4 months EVERY 1 month " +
    "CLIFF LATER OF(vestingStart + 2 months, EVENT ipo)";

  it("event cliff, monthly", () => {
    // Each row keeps the date it would have had. No earliest date is known for the
    // event, so there is no `floor` key at all.
    expect(installments(MONTHLY, { grantQuantity: 10 })).toStrictEqual([
      held({ amount: 2, date: "2025-02-15" }),
      held({ amount: 3, date: "2025-03-15" }),
      held({ amount: 2, date: "2025-04-15" }),
      held({ amount: 3, date: "2025-05-15" }),
    ]);
  });

  it("event cliff, every 14 days", () => {
    expect(installments(FORTNIGHTLY, { grantQuantity: 10 })).toStrictEqual([
      held({ amount: 2, date: "2025-01-29" }),
      held({ amount: 3, date: "2025-02-12" }),
      held({ amount: 2, date: "2025-02-26" }),
      held({ amount: 3, date: "2025-03-12" }),
    ]);
  });

  it("event cliff, granted partway through", () => {
    // The two dates before the grant collapse onto it.
    expect(
      installments(MONTHLY, { grantQuantity: 10, grantDate: "2025-03-20" }),
    ).toStrictEqual([
      held({ amount: 5, date: "2025-03-20" }),
      held({ amount: 2, date: "2025-04-15" }),
      held({ amount: 3, date: "2025-05-15" }),
    ]);
  });

  it("event cliff, granted on one of the vesting dates", () => {
    // March 15 is both a vesting date and the grant date: one row, not two.
    expect(
      installments(MONTHLY, { grantQuantity: 10, grantDate: "2025-03-15" }),
    ).toStrictEqual([
      held({ amount: 5, date: "2025-03-15" }),
      held({ amount: 2, date: "2025-04-15" }),
      held({ amount: 3, date: "2025-05-15" }),
    ]);
  });

  it("event cliff, every 14 days, granted partway through", () => {
    expect(
      installments(FORTNIGHTLY, { grantQuantity: 10, grantDate: "2025-02-20" }),
    ).toStrictEqual([
      held({ amount: 5, date: "2025-02-20" }),
      held({ amount: 2, date: "2025-02-26" }),
      held({ amount: 3, date: "2025-03-12" }),
    ]);
  });

  it("event cliff, granted after the last vesting date", () => {
    expect(
      installments(MONTHLY, { grantQuantity: 10, grantDate: "2025-08-01" }),
    ).toStrictEqual([held({ amount: 10, date: "2025-08-01" })]);
  });

  it("two months and an event", () => {
    // Nothing can land before the two months are up, and every row says so. Its own
    // date doesn't move, even February's, which is earlier than that floor.
    expect(
      installments(TWO_MONTHS_AND_IPO, { grantQuantity: 10 }),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-02-15", floor: "2025-03-15" }),
      held({ amount: 3, date: "2025-03-15", floor: "2025-03-15" }),
      held({ amount: 2, date: "2025-04-15", floor: "2025-03-15" }),
      held({ amount: 3, date: "2025-05-15", floor: "2025-03-15" }),
    ]);
  });

  it("two months and an event, granted partway through", () => {
    // Here the floor ends up before the grant date. It is reported as is.
    expect(
      installments(TWO_MONTHS_AND_IPO, {
        grantQuantity: 10,
        grantDate: "2025-03-20",
      }),
    ).toStrictEqual([
      held({ amount: 5, date: "2025-03-20", floor: "2025-03-15" }),
      held({ amount: 2, date: "2025-04-15", floor: "2025-03-15" }),
      held({ amount: 3, date: "2025-05-15", floor: "2025-03-15" }),
    ]);
  });

  it("event cliff, fewer shares than installments", () => {
    expect(installments(MONTHLY, { grantQuantity: 2 })).toStrictEqual([
      held({ amount: 0, date: "2025-02-15" }),
      held({ amount: 1, date: "2025-03-15" }),
      held({ amount: 0, date: "2025-04-15" }),
      held({ amount: 1, date: "2025-05-15" }),
    ]);
  });

  it("event cliff, fewer shares than installments, granted partway through", () => {
    // Three shares over six months, one every other month. February's nothing and
    // March's one merge onto the grant date; the empty months after it stay.
    expect(
      installments(
        "VEST FROM DATE 2025-01-15 OVER 6 months EVERY 1 month CLIFF EVENT ipo",
        { grantQuantity: 3, grantDate: "2025-03-20" },
      ),
    ).toStrictEqual([
      held({ amount: 1, date: "2025-03-20" }),
      held({ amount: 0, date: "2025-04-15" }),
      held({ amount: 1, date: "2025-05-15" }),
      held({ amount: 0, date: "2025-06-15" }),
      held({ amount: 1, date: "2025-07-15" }),
    ]);
  });
});

// The earlier of an impossible date and an event. The date half is dead, but the
// event could still fire, so the cliff is open without being an event cliff proper.
describe("the cliff is undecided for another reason", () => {
  const CLIFF =
    " CLIFF EARLIER OF(DATE 2025-06-01 BEFORE DATE 2025-03-01, EVENT ipo)";

  it("undecided cliff, monthly", () => {
    expect(
      installments(
        "VEST FROM DATE 2025-01-01 OVER 4 months EVERY 1 month" + CLIFF,
        { grantQuantity: 10 },
      ),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-02-01" }),
      held({ amount: 3, date: "2025-03-01" }),
      held({ amount: 2, date: "2025-04-01" }),
      held({ amount: 3, date: "2025-05-01" }),
    ]);
  });

  it("undecided cliff, every 10 days, granted partway through", () => {
    expect(
      installments(
        "VEST FROM DATE 2025-01-01 OVER 40 days EVERY 10 days" + CLIFF,
        { grantQuantity: 10, grantDate: "2025-01-25" },
      ),
    ).toStrictEqual([
      held({ amount: 5, date: "2025-01-25" }),
      held({ amount: 2, date: "2025-01-31" }),
      held({ amount: 3, date: "2025-02-10" }),
    ]);
  });
});

// One program, four answers. Starting on the 30th and running through February and a
// couple of 31-day months is what it takes to tell all four rules apart.
describe("which day of the month a held row lands on", () => {
  const FROM_THE_30TH =
    "VEST FROM DATE 2025-01-30 OVER 5 months EVERY 1 month CLIFF EVENT ipo";

  it("from the 30th, on the start's day", () => {
    expect(
      installments(FROM_THE_30TH, {
        grantQuantity: 13,
        vesting_day_of_month: "VESTING_START_DAY",
      }),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-02-28" }),
      held({ amount: 3, date: "2025-03-30" }),
      held({ amount: 2, date: "2025-04-30" }),
      held({ amount: 3, date: "2025-05-30" }),
      held({ amount: 3, date: "2025-06-30" }),
    ]);
  });

  it("from the 30th, on the day before the start's day", () => {
    // February is cut to the 28th first and then stepped back, giving the 27th.
    expect(
      installments(FROM_THE_30TH, {
        grantQuantity: 13,
        vesting_day_of_month: "VESTING_START_DAY_MINUS_ONE",
      }),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-02-27" }),
      held({ amount: 3, date: "2025-03-29" }),
      held({ amount: 2, date: "2025-04-29" }),
      held({ amount: 3, date: "2025-05-29" }),
      held({ amount: 3, date: "2025-06-29" }),
    ]);
  });

  it("from the 30th, on the first of the month", () => {
    expect(
      installments(FROM_THE_30TH, {
        grantQuantity: 13,
        vesting_day_of_month: "FIRST_DAY_OF_MONTH",
      }),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-02-01" }),
      held({ amount: 3, date: "2025-03-01" }),
      held({ amount: 2, date: "2025-04-01" }),
      held({ amount: 3, date: "2025-05-01" }),
      held({ amount: 3, date: "2025-06-01" }),
    ]);
  });

  it("from the 30th, on the last of the month", () => {
    expect(
      installments(FROM_THE_30TH, {
        grantQuantity: 13,
        vesting_day_of_month: "LAST_DAY_OF_MONTH",
      }),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-02-28" }),
      held({ amount: 3, date: "2025-03-31" }),
      held({ amount: 2, date: "2025-04-30" }),
      held({ amount: 3, date: "2025-05-31" }),
      held({ amount: 3, date: "2025-06-30" }),
    ]);
  });

  it("from the 1st, on the day before the start's day", () => {
    // The day before the 1st is in the month before, so the first installment is
    // dated in January, the same month the schedule starts.
    expect(
      installments(
        "VEST FROM DATE 2025-01-01 OVER 4 months EVERY 1 month CLIFF EVENT ipo",
        {
          grantQuantity: 10,
          vesting_day_of_month: "VESTING_START_DAY_MINUS_ONE",
        },
      ),
    ).toStrictEqual([
      held({ amount: 2, date: "2025-01-31" }),
      held({ amount: 3, date: "2025-02-28" }),
      held({ amount: 2, date: "2025-03-31" }),
      held({ amount: 3, date: "2025-04-30" }),
    ]);
  });
});

// A chain that began on January 31 and hands over on some other day. The tail counts
// its months from the handover but keeps aiming for the 31st, the day the chain
// began on. The first segment has no cliff, so its rows are already real vests.
describe("a THEN tail whose chain began on the 31st", () => {
  const HEAD = "0.4 VEST FROM DATE 2025-01-31 OVER 1 month EVERY 1 month ";
  const TAIL = "THEN 0.6 VEST OVER 4 months EVERY 1 month ";
  const HELD_TAIL = HEAD + TAIL + "CLIFF EVENT ipo";

  it("tail from the 31st, on the start's day", () => {
    // Handover is February 28, but the tail doesn't settle on the 28th.
    expect(installments(HELD_TAIL, { grantQuantity: 25 })).toStrictEqual([
      vests({ amount: 10, date: "2025-02-28" }),
      held({ amount: 3, date: "2025-03-31" }),
      held({ amount: 4, date: "2025-04-30" }),
      held({ amount: 4, date: "2025-05-31" }),
      held({ amount: 4, date: "2025-06-30" }),
    ]);
  });

  it("tail from the 31st, on the day before the start's day", () => {
    // The day before the 31st, or before the month's end when there is no 31st:
    // the 30th in March and May, the 29th in April and June.
    expect(
      installments(HELD_TAIL, {
        grantQuantity: 25,
        vesting_day_of_month: "VESTING_START_DAY_MINUS_ONE",
      }),
    ).toStrictEqual([
      vests({ amount: 10, date: "2025-02-27" }),
      held({ amount: 3, date: "2025-03-30" }),
      held({ amount: 4, date: "2025-04-29" }),
      held({ amount: 4, date: "2025-05-30" }),
      held({ amount: 4, date: "2025-06-29" }),
    ]);
  });

  it("tail from the 31st, granted partway through the tail", () => {
    // The head's row and the tail's first two all move up to the grant date. The
    // tail's stay separate from the head's, since only the tail's are waiting.
    expect(
      installments(HELD_TAIL, { grantQuantity: 25, grantDate: "2025-05-10" }),
    ).toStrictEqual([
      vests({ amount: 10, date: "2025-05-10" }),
      held({ amount: 7, date: "2025-05-10" }),
      held({ amount: 4, date: "2025-05-31" }),
      held({ amount: 4, date: "2025-06-30" }),
    ]);
  });

  it("tail from the 31st, fewer shares than installments", () => {
    // Five shares: two for the head, three for the tail's four months.
    expect(installments(HELD_TAIL, { grantQuantity: 5 })).toStrictEqual([
      vests({ amount: 2, date: "2025-02-28" }),
      held({ amount: 0, date: "2025-03-31" }),
      held({ amount: 1, date: "2025-04-30" }),
      held({ amount: 1, date: "2025-05-31" }),
      held({ amount: 1, date: "2025-06-30" }),
    ]);
  });

  it("tail from the 31st, handed over by a segment counted in days", () => {
    // Twenty days takes the head to February 20. The tail's first date is still the
    // 31st of March, not the 20th.
    expect(
      installments(
        "0.4 VEST FROM DATE 2025-01-31 OVER 20 days EVERY 10 days " +
          TAIL +
          "CLIFF EVENT ipo",
        { grantQuantity: 25 },
      ),
    ).toStrictEqual([
      vests({ amount: 5, date: "2025-02-10" }),
      vests({ amount: 5, date: "2025-02-20" }),
      held({ amount: 3, date: "2025-03-31" }),
      held({ amount: 4, date: "2025-04-30" }),
      held({ amount: 4, date: "2025-05-31" }),
      held({ amount: 4, date: "2025-06-30" }),
    ]);
  });

  it("third segment of a chain from the 31st", () => {
    // The middle segment ends on April 30. The day still comes from the very first
    // date in the chain, two segments back.
    expect(
      installments(
        "0.2 VEST FROM DATE 2025-01-31 OVER 1 month EVERY 1 month " +
          "THEN 0.2 VEST OVER 2 months EVERY 1 month " +
          TAIL +
          "CLIFF EVENT ipo",
        { grantQuantity: 25 },
      ),
    ).toStrictEqual([
      vests({ amount: 5, date: "2025-02-28" }),
      vests({ amount: 2, date: "2025-03-31" }),
      vests({ amount: 3, date: "2025-04-30" }),
      held({ amount: 3, date: "2025-05-31" }),
      held({ amount: 4, date: "2025-06-30" }),
      held({ amount: 4, date: "2025-07-31" }),
      held({ amount: 4, date: "2025-08-31" }),
    ]);
  });

  it("tail from the 31st, cliff of two months and an event", () => {
    // The two months run from the February 28 handover, so the floor is April 28
    // even though April's installment is on the 30th.
    expect(
      installments(
        HEAD + TAIL + "CLIFF LATER OF(vestingStart + 2 months, EVENT ipo)",
        { grantQuantity: 25 },
      ),
    ).toStrictEqual([
      vests({ amount: 10, date: "2025-02-28" }),
      held({ amount: 3, date: "2025-03-31", floor: "2025-04-28" }),
      held({ amount: 4, date: "2025-04-30", floor: "2025-04-28" }),
      held({ amount: 4, date: "2025-05-31", floor: "2025-04-28" }),
      held({ amount: 4, date: "2025-06-30", floor: "2025-04-28" }),
    ]);
  });

  it("tail from the 31st, impossible cliff, granted the day before a vesting date", () => {
    // These rows have no dates to look at, but May 31 is one day after the grant.
    // Had the tail been on the 28th, May would have merged as well.
    expect(
      installments(
        HEAD + TAIL + "CLIFF DATE 2025-06-01 BEFORE DATE 2025-03-01",
        { grantQuantity: 25, grantDate: "2025-05-30" },
      ),
    ).toStrictEqual([
      vests({ amount: 10, date: "2025-05-30" }),
      impossible({ amount: 7 }),
      impossible({ amount: 4 }),
      impossible({ amount: 4 }),
    ]);
  });
});
