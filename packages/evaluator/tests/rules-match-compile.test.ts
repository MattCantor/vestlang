// Installments are calculated in two places. A program that fits one template goes
// to the compiler in `@vestlang/core`. Any other program is worked out by the
// evaluator itself, in `classify`, which lays each statement out and allocates the
// shares on its own. A program that fits a template can be calculated both ways, and
// the answers have to match, or the same terms would vest differently depending on
// what else is in the program.
//
// This runs a large generated family of programs through both and compares every row.

import { isDeepStrictEqual } from "node:util";
import { describe, it, expect } from "vitest";
import { compileWithProvenance } from "@vestlang/core";
import { parse } from "@vestlang/dsl";
import { normalizeProgram } from "@vestlang/normalizer";
import { fracSum } from "@vestlang/utils";
import type { Installment } from "@vestlang/types";
import { numericToFraction } from "@vestlang/vesting-math";
import { classify } from "../src/resolve/classify.js";
import { resolveToCore } from "../src/resolve/index.js";
import {
  buildTemplate,
  resolveStatements,
  type StmtResolution,
} from "../src/resolve/lower.js";
import { createEvaluationContext } from "../src/utils.js";
import {
  AXES,
  generateCases,
  type AxisName,
  type GeneratedCase,
} from "./rules-match-compile.gen.js";

const MIN_COMPARED = 3_000;
const MIN_PER_GROUP = 100;

// Situations where the two calculations are most likely to part, each read off how
// the program actually resolved rather than off what the generator meant to write.
const SITUATIONS = [
  "a later monthly segment starts on another day than the chain did",
  "a row combined onto the grant date",
  "a chain with a fired event cliff",
  "a repeating fraction of 10^10 shares or more",
  "dated rows, then an unfired cliff on the last segment",
  "a waiting row",
  "a start on an unfired event, every row waiting",
  "dated and waiting rows, a repeating fraction, 10^10 shares or more",
] as const;
type Situation = (typeof SITUATIONS)[number];

interface Comparison {
  /** Dated and waiting rows together, on the compiler's side. */
  rowCount: number;
  /** What came out different, empty when the two calculations agree. */
  differences: string[];
  situations: Situation[];
}

const dateAndAmount = ({ date, amount }: { date: string; amount: number }) => ({
  date,
  amount,
});

const isFiredCliff = ({ cliff }: StmtResolution): boolean =>
  cliff.state === "EVENT_HELD" && cliff.firing !== undefined;
const isUnfiredCliff = ({ cliff }: StmtResolution): boolean =>
  cliff.state === "EVENT_HELD" && cliff.firing === undefined;

const startsOnAnotherDay = ({ chain, start, periodicity }: StmtResolution) =>
  chain.role === "tail" &&
  start.state === "RESOLVED" &&
  periodicity.type === "MONTHS" &&
  start.date.slice(8) !== chain.origin.slice(8);

/** Calculate one case both ways. Undefined when it doesn't fit one template. */
const compareBothWays = ({
  dsl,
  context,
  axes,
}: GeneratedCase): Comparison | undefined => {
  const program = normalizeProgram(parse(dsl));
  const ctx = createEvaluationContext(context, "resolution");
  const resolutions = resolveStatements(program, ctx);
  const build = buildTemplate(resolutions, ctx);
  if (!build.ok) return undefined;

  const fromTemplate = resolveToCore(program, context);
  if (fromTemplate.kind !== "template") {
    throw new Error(`Built a template but resolved without one: ${dsl}`);
  }
  const dated = fromTemplate.installments.map(dateAndAmount);
  const waiting = fromTemplate.pendingInstallments;

  // A template stores each statement's share of the grant as a decimal with ten
  // places, so a third is stored as very slightly more or less than a third. The
  // compiler only ever sees the decimal, while `classify` normally works from the
  // exact fraction, and on a large grant that alone moves shares from one row to
  // another. So `classify` is given the stored decimals too. What this checks is that
  // the two agree when they start from the same stored values, and not that a decimal
  // gives the same answer as the fraction it stands for.
  const stored = resolutions.map((r, i) => ({
    ...r,
    percentage: numericToFraction(build.template.statements[i].percentage),
  }));
  const differences: string[] = [];
  let fromRules: readonly Installment[] = [];
  try {
    fromRules = classify({
      ok: false,
      why: "events",
      // `classify` only passes the reason along, so any one will do.
      reason: { kind: "OVERLAPPING_ABSOLUTE_STARTS" },
      resolutions: stored,
      ctx,
    }).verdict.installments;
  } catch (error) {
    // The compiler had an answer, so this counts as a difference like any other
    // rather than ending the run before the remaining cases are compared.
    differences.push(`the evaluator's own rules threw: ${String(error)}`);
  }

  // This one is not a second opinion on the numbers, because `resolveToCore` calls
  // the same function. It shows that the evaluator hands the template to the compiler
  // unchanged. It covers dated rows only, since the compiler doesn't list shares that
  // are still waiting.
  const compiled = compileWithProvenance(
    build.template,
    build.totalShares,
    build.runtime,
  );

  const total = [...dated, ...waiting].reduce(
    (sum, row) => sum + BigInt(row.amount),
    0n,
  );

  const check = (name: string, actual: unknown, expected: unknown): void => {
    if (!isDeepStrictEqual(actual, expected)) differences.push(name);
  };
  check(
    "dated rows",
    fromRules.flatMap((r) => (r.state === "RESOLVED" ? dateAndAmount(r) : [])),
    dated,
  );
  check(
    "waiting rows",
    fromRules.filter((r) => r.state !== "RESOLVED"),
    waiting,
  );
  check("total", total, BigInt(context.grantQuantity));
  check(
    "sum of the exact fractions",
    fracSum(resolutions.map((r) => r.percentage)),
    { numerator: 1, denominator: 1 },
  );
  check("compiler called directly", compiled.installments, dated);

  const isChain = resolutions.length > 1;
  const isLargeAndRepeating =
    axes.fractions.includes("repeating") && context.grantQuantity >= 10 ** 10;
  const applies: Record<Situation, boolean> = {
    "a later monthly segment starts on another day than the chain did":
      resolutions.some(startsOnAnotherDay),
    "a row combined onto the grant date": compiled.contributions.some(
      (c) => c.scheduledDate < c.date,
    ),
    "a chain with a fired event cliff":
      isChain && resolutions.some(isFiredCliff),
    "a repeating fraction of 10^10 shares or more": isLargeAndRepeating,
    "dated rows, then an unfired cliff on the last segment":
      dated.length > 0 && isUnfiredCliff(resolutions[resolutions.length - 1]),
    "a waiting row": waiting.length > 0,
    "a start on an unfired event, every row waiting":
      resolutions[0].start.state === "PENDING_EVENT" &&
      waiting.length > 0 &&
      dated.length === 0,
    "dated and waiting rows, a repeating fraction, 10^10 shares or more":
      isLargeAndRepeating && dated.length > 0 && waiting.length > 0,
  };

  return {
    rowCount: dated.length + waiting.length,
    differences,
    situations: SITUATIONS.filter((s) => applies[s]),
  };
};

// The whole family is worked out once, on first use from inside a test, so its cost
// and the code it exercises belong to these tests and not to loading the file.
const TIMEOUT_MS = 60_000;

const runFamily = () => {
  const cases = generateCases();
  const built = cases.flatMap((generated) => {
    const comparison = compareBothWays(generated);
    return comparison ? [{ generated, comparison }] : [];
  });
  // Two empty lists always match, so a case with no rows shows nothing.
  const compared = built.filter(({ comparison }) => comparison.rowCount > 0);
  return { cases, built, compared };
};
let family: ReturnType<typeof runFamily> | undefined;
const theFamily = () => (family ??= runFamily());

describe("a program that fits one template", () => {
  it(
    "gets the same rows from the compiler and from the evaluator's own rules",
    () => {
      const { built } = theFamily();
      const mismatches = built.flatMap(({ generated, comparison }) =>
        comparison.differences.length > 0
          ? [
              {
                dsl: generated.dsl,
                context: generated.context,
                differences: comparison.differences,
              },
            ]
          : [],
      );
      expect(
        mismatches,
        `${mismatches.length} of ${built.length} cases differ`,
      ).toEqual([]);
    },
    TIMEOUT_MS,
  );

  // Without these, a change that stopped most programs from fitting a template would
  // leave the comparison above passing with little or nothing in it.
  it(
    "is compared often enough, and in every kind of case",
    () => {
      const { cases, built, compared } = theFamily();
      const axisCounts = (Object.keys(AXES) as AxisName[]).flatMap((axis) =>
        AXES[axis].map((value) => ({
          group: `${axis}: ${value}`,
          count: compared.filter(({ generated }) =>
            (generated.axes[axis] as readonly string[]).includes(value),
          ).length,
        })),
      );
      const situationCounts = SITUATIONS.map((situation) => ({
        group: situation,
        count: compared.filter(({ comparison }) =>
          comparison.situations.includes(situation),
        ).length,
      }));

      expect(
        compared.length,
        `${cases.length} generated, ${cases.length - built.length} not a template, ` +
          `${built.length - compared.length} with no rows`,
      ).toBeGreaterThanOrEqual(MIN_COMPARED);
      expect(
        [...axisCounts, ...situationCounts].filter(
          ({ count }) => count < MIN_PER_GROUP,
        ),
      ).toEqual([]);
    },
    TIMEOUT_MS,
  );
});
