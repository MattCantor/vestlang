// Holds the two engine packages, and every file that imports them, to the agreed
// list of names in `scripts/lib/engine-surface.mts`. The made-up files show that each
// rule catches what it should; the last test runs the same checker on the real repo.
import { execFileSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  ENGINE_EXPORTS,
  enginePackageOf,
  findEngineSurfaceViolations,
  moduleReferences,
  type EngineExport,
  type EnginePackage,
  type EngineViolation,
  type SourceText,
} from "../../../scripts/lib/engine-surface.mjs";

const CORE = "@vestlang/core";
const MATH = "@vestlang/vesting-math";

const CORE_INDEX = "packages/core/src/index.ts";
const MATH_INDEX = "packages/vesting-math/src/index.ts";
const UMBRELLA_INDEX = "packages/vestlang/src/index.ts";
const VESTLANG_SOURCE = "packages/evaluator/src/example.ts";
const VESTLANG_TEST = "packages/evaluator/tests/example.test.ts";

// --- a small valid engine to break one thing at a time ---------------------

const namesOf = (pkg: EnginePackage, kind: EngineExport["kind"]): string[] =>
  ENGINE_EXPORTS.filter((e) => e.package === pkg && e.kind === kind).map(
    (e) => e.name,
  );

const reExport = (names: string[], from: string): string =>
  `export { ${names.join(", ")} } from "${from}";\n`;

// Types are re-exported without the `type` keyword, so the checker has to look at
// the file they come from to tell them from values.
const validIndex = (pkg: EnginePackage): string =>
  reExport(namesOf(pkg, "value"), "./values") +
  reExport(namesOf(pkg, "type"), "./types");

const engineFiles = (pkg: EnginePackage, dir: string): SourceText[] => [
  { path: `${dir}/src/index.ts`, content: validIndex(pkg) },
  {
    path: `${dir}/src/values.ts`,
    content: namesOf(pkg, "value")
      .map((name) => `export const ${name} = 1;\n`)
      .join(""),
  },
  {
    path: `${dir}/src/types.ts`,
    content: namesOf(pkg, "type")
      .map((name) => `export interface ${name} { x: 1 }\n`)
      .join(""),
  },
];

const VALID_ENGINE = [
  ...engineFiles(CORE, "packages/core"),
  ...engineFiles(MATH, "packages/vesting-math"),
];

/** Checks the valid engine with the given files added, or replaced by path. */
const check = (...changes: SourceText[]): EngineViolation[] => {
  const changed = new Set(changes.map((file) => file.path));
  return findEngineSurfaceViolations([
    ...VALID_ENGINE.filter((file) => !changed.has(file.path)),
    ...changes,
  ]);
};

/** Checks one file whose only fault is the given one. */
const expectOnly = (
  file: SourceText,
  rule: EngineViolation["rule"],
  subject: string,
): void => {
  expect(check(file)).toEqual([{ path: file.path, rule, subject }]);
};

// --- the engine's own exports ----------------------------------------------

describe("an engine index", () => {
  const CORE_INDEX_TEXT = validIndex(CORE);

  it("passes when it exports exactly the listed names", () => {
    expect(check()).toEqual([]);
  });

  it("may not export a name that isn't listed", () => {
    expectOnly(
      {
        path: CORE_INDEX,
        content: `${CORE_INDEX_TEXT}export { extra } from "./extra";`,
      },
      "index-exports-unlisted-name",
      "extra",
    );
  });

  it("must export every listed name", () => {
    const content =
      reExport(
        namesOf(MATH, "value").filter((name) => name !== "sumShares"),
        "./values",
      ) + reExport(namesOf(MATH, "type"), "./types");
    expectOnly(
      { path: MATH_INDEX, content },
      "index-lacks-listed-name",
      "sumShares",
    );
  });

  it("may not export a listed value under `export type`", () => {
    const content =
      reExport(
        namesOf(CORE, "value").filter((name) => name !== "compile"),
        "./values",
      ) +
      `export type { compile } from "./values";\n` +
      reExport(namesOf(CORE, "type"), "./types");
    expectOnly(
      { path: CORE_INDEX, content },
      "index-exports-wrong-kind",
      "compile",
    );
  });

  it("may not export a listed value that is declared as an interface", () => {
    const content = namesOf(CORE, "value")
      .map((name) =>
        name === "compile"
          ? `export interface ${name} { x: 1 }\n`
          : `export const ${name} = 1;\n`,
      )
      .join("");
    expect(check({ path: "packages/core/src/values.ts", content })).toEqual([
      {
        path: CORE_INDEX,
        rule: "index-exports-wrong-kind",
        subject: "compile",
      },
    ]);
  });

  it("may not re-export a name its source file doesn't have", () => {
    const content = namesOf(CORE, "value")
      .filter((name) => name !== "compile")
      .map((name) => `export const ${name} = 1;\n`)
      .join("");
    expect(check({ path: "packages/core/src/values.ts", content })).toEqual([
      { path: CORE_INDEX, rule: "index-export-unresolved", subject: "compile" },
    ]);
  });

  it("may not take a listed name from itself", () => {
    const content =
      reExport(
        namesOf(CORE, "value").filter((name) => name !== "compile"),
        "./values",
      ) +
      reExport(["compile"], "./index") +
      reExport(namesOf(CORE, "type"), "./types");
    expectOnly(
      { path: CORE_INDEX, content },
      "index-export-unresolved",
      "compile",
    );
  });

  it("counts a value as a type when a file along the way exports it with `type`", () => {
    const content =
      reExport(
        namesOf(CORE, "value").filter((name) => name !== "compile"),
        "./values",
      ) +
      reExport(["compile"], "./between") +
      reExport(namesOf(CORE, "type"), "./types");
    expect(
      check(
        { path: CORE_INDEX, content },
        {
          path: "packages/core/src/between.ts",
          content: `export type { compile } from "./values";`,
        },
      ),
    ).toEqual([
      {
        path: CORE_INDEX,
        rule: "index-exports-wrong-kind",
        subject: "compile",
      },
    ]);
  });

  it.each([`export * from "./values";`, `export const extra = 1;`])(
    "may not contain `%s`",
    (statement) => {
      expectOnly(
        { path: CORE_INDEX, content: CORE_INDEX_TEXT + statement },
        "index-not-named-re-export",
        statement,
      );
    },
  );

  it("must be among the files checked", () => {
    expect(
      findEngineSurfaceViolations(
        VALID_ENGINE.filter((file) => file.path !== CORE_INDEX),
      ),
    ).toEqual([{ path: CORE_INDEX, rule: "index-missing", subject: CORE }]);
  });
});

// --- which names a file may import -----------------------------------------

describe("names imported from the engine", () => {
  it.each([
    [`import { secret } from "${CORE}";`, "imports-unlisted-name", "secret"],
    [
      `import { secret as compile } from "${CORE}";`,
      "imports-unlisted-name",
      "secret",
    ],
    [
      `import type { Secret } from "${MATH}";`,
      "imports-unlisted-name",
      "Secret",
    ],
    [`export { secret } from "${CORE}";`, "imports-unlisted-name", "secret"],
    [
      `import { sumShares } from "${MATH}";`,
      "imports-compiler-only-name",
      "sumShares",
    ],
    [
      `import { isValidCalendarDate } from "${MATH}";`,
      "imports-compiler-only-name",
      "isValidCalendarDate",
    ],
  ] as const)("vestlang source may not write %s", (content, rule, subject) => {
    expectOnly({ path: VESTLANG_SOURCE, content }, rule, subject);
  });

  // A file counts as a test by its directory or by its name; either is enough.
  it.each([
    VESTLANG_TEST,
    "packages/evaluator/tests/helpers.ts",
    "packages/evaluator/src/example.test.ts",
    "packages/evaluator/src/example.spec.ts",
  ])(
    "a vestlang test (%s) may import a helper to compare with vestlang's copy",
    (path) => {
      const content = `import { isValidCalendarDate, NUMERIC_PATTERN_SOURCE, tryNumericToFraction } from "${MATH}";`;
      expect(check({ path, content })).toEqual([]);
    },
  );

  it("a vestlang test may not import any other compiler-only name", () => {
    expectOnly(
      {
        path: VESTLANG_TEST,
        content: `import { sumShares } from "${MATH}";`,
      },
      "imports-compiler-only-name",
      "sumShares",
    );
  });

  it("vestlang source may import several listed names, types among them", () => {
    const content = `import {\n  addPeriod,\n  type RawEvent,\n  MAX_INSTALLMENTS as cap,\n} from "${MATH}";`;
    expect(check({ path: VESTLANG_SOURCE, content })).toEqual([]);
  });

  it("the compiler may import compiler-only math names", () => {
    const content = `import { sumShares } from "${MATH}";`;
    expect(check({ path: "packages/core/src/example.ts", content })).toEqual(
      [],
    );
  });

  it("the compiler may not import an unlisted math name", () => {
    expectOnly(
      {
        path: "packages/core/src/example.ts",
        content: `import { bigReduce } from "${MATH}";`,
      },
      "imports-unlisted-name",
      "bigReduce",
    );
  });

  it("the math package may not import the compiler", () => {
    expectOnly(
      {
        path: "packages/vesting-math/src/example.ts",
        content: `import { compile } from "${CORE}";`,
      },
      "math-imports-compiler",
      CORE,
    );
  });
});

// --- how a file may reach the engine ---------------------------------------

describe("the way a file reaches the engine", () => {
  it("may not be a subpath", () => {
    expectOnly(
      {
        path: VESTLANG_SOURCE,
        content: `import { compile } from "${CORE}/compile";`,
      },
      "engine-by-subpath",
      `${CORE}/compile`,
    );
  });

  it("may not be a subpath for the compiler either", () => {
    expectOnly(
      {
        path: "packages/core/src/example.ts",
        content: `import { addPeriod } from "${MATH}/dates";`,
      },
      "engine-by-subpath",
      `${MATH}/dates`,
    );
  });

  it.each([
    [VESTLANG_SOURCE, "../../core/src/compile"],
    ["packages/core/src/example.ts", "../../vesting-math/src/dates"],
  ])("may not be a relative path: %s importing %s", (path, specifier) => {
    expectOnly(
      { path, content: `import { something } from "${specifier}";` },
      "engine-by-relative-path",
      specifier,
    );
  });

  it.each([
    `import * as engine from "${CORE}";`,
    `export * from "${CORE}";`,
    `export * as core from "${CORE}";`,
    `import engine from "${CORE}";`,
    `import engine, { compile } from "${CORE}";`,
    `import "${CORE}";`,
    `import {} from "${CORE}";`,
    `import engine = require("${CORE}");`,
    `const engine = await import("${CORE}");`,
    `type Runtime = import("${CORE}").VestingRuntime;`,
    `declare module "${CORE}" { interface Extra { x: 1 } }`,
  ])("may not be %s", (content) => {
    expectOnly({ path: VESTLANG_SOURCE, content }, "engine-not-by-name", CORE);
  });
});

describe("the published vestlang package's index", () => {
  it("may re-export the compiler as `core`", () => {
    const content = `export * as core from "${CORE}";`;
    expect(check({ path: UMBRELLA_INDEX, content })).toEqual([]);
  });

  it.each([
    [`export * as math from "${MATH}";`, "engine-not-by-name", MATH],
    [`export * as engine from "${CORE}";`, "engine-not-by-name", CORE],
    [`export * from "${CORE}";`, "engine-not-by-name", CORE],
    [`import { secret } from "${CORE}";`, "imports-unlisted-name", "secret"],
  ] as const)("may not contain %s", (content, rule, subject) => {
    expectOnly({ path: UMBRELLA_INDEX, content }, rule, subject);
  });
});

describe("a relative import inside an engine package", () => {
  it("may not leave the package", () => {
    expectOnly(
      {
        path: "packages/core/tests/example.test.ts",
        content: `import { helper } from "../../utils/src/helper";`,
      },
      "engine-reaches-outside-its-package",
      "../../utils/src/helper",
    );
  });

  it("may point at the package's own files", () => {
    const content = `import { helper } from "./helpers";\nimport { compile } from "../src/compile";`;
    expect(
      check({ path: "packages/core/tests/example.test.ts", content }),
    ).toEqual([]);
  });
});

// --- the real repo ---------------------------------------------------------

const REPO_ROOT = fileURLToPath(new URL("../../../", import.meta.url));
const ROOTS = ["packages", "apps", "tests", "scripts"];

// Asking git for the files leaves out build output without naming any directory.
// The generated parser is tracked, so it is included, and it has to be: it holds the
// grammar's import from the compiler, which can't be read from the `.peggy` source.
function repoFiles(): SourceText[] {
  const listing = execFileSync(
    "git",
    [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      ...ROOTS,
    ],
    { cwd: REPO_ROOT, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 },
  );
  return (
    listing
      .split("\0")
      .filter((path) => /\.(?:[cm]?[jt]s|[jt]sx)$/.test(path))
      // Git still lists a tracked file that was deleted but not yet staged.
      .filter((path) => existsSync(join(REPO_ROOT, path)))
      .map((path) => ({
        path,
        content: readFileSync(join(REPO_ROOT, path), "utf8"),
      }))
  );
}

describe("this repo", () => {
  it("keeps to the agreed engine names", { timeout: 60_000 }, () => {
    const files = repoFiles();
    expect(findEngineSurfaceViolations(files)).toEqual([]);

    // Finding nothing wrong means little if part of the repo was never read, so
    // check that the scan saw files and imports known to be there.
    for (const root of ROOTS) {
      expect(
        files.some((file) => file.path.startsWith(`${root}/`)),
        `files under ${root}/`,
      ).toBe(true);
    }

    const importedOutsideEngine = new Set(
      files
        .filter((file) => enginePackageOf(file.path) === undefined)
        .flatMap(moduleReferences)
        .map((reference) => reference.specifier),
    );
    expect(importedOutsideEngine).toContain(CORE);
    expect(importedOutsideEngine).toContain(MATH);

    const parser = files.find(
      (file) => file.path === "packages/dsl/src/generated/grammar.js",
    );
    expect(parser && moduleReferences(parser)).toContainEqual({
      form: "named",
      specifier: CORE,
      names: ["isContingentStartSentinel"],
    });
  });
});
