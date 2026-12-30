// Shows that the calculation engine stands on its own. The engine is two
// packages, the compiler `@vestlang/core` and the math under it,
// `@vestlang/vesting-math`, and both are meant to be lifted out of this repo.
// Inside the repo a stray dependency on anything else here goes unnoticed,
// because everything else is always within reach. So this script copies just the
// two packages into an empty directory outside the repo and works there: install,
// build, typecheck, test, and load the built compiler from a CommonJS script.
//
// On failure the copy is left in place, and its path printed, for inspection.

import { spawnSync } from "node:child_process";
import {
  cpSync,
  lstatSync,
  mkdtempSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, isAbsolute, join, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";

const MATH_DIR = "packages/vesting-math";
const CORE_DIR = "packages/core";

// Everything the copy receives besides the two packages. The lockfile pins the
// same dependency versions the repo uses, so an upstream release can't fail this
// check. Adding a file here means the engine needs something more from the repo.
const ROOT_FILES = ["pnpm-lock.yaml"];

const WORKSPACE_YAML = `packages:
  - "${MATH_DIR}"
  - "${CORE_DIR}"
`;

// What a CommonJS consumer of core does: require it by name, check a template,
// compile it. 1,000 shares vest over a year in four quarterly installments, with
// a six-month cliff releasing half; the two remaining quarters split the rest.
const COMMONJS_SCRIPT = `"use strict";
const assert = require("node:assert/strict");
const { compile, validateTemplateAllocatable } = require("@vestlang/core");

const template = {
  object_type: "VESTING_TERMS",
  id: "quarterly-with-cliff",
  statements: [
    {
      order: 1,
      schedule: {
        occurrences: 4,
        period: 3,
        period_type: "MONTHS",
        cliff: { length: 6, period_type: "MONTHS", percentage: "0.5" },
      },
      percentage: "1",
    },
  ],
};

assert.equal(validateTemplateAllocatable(template).valid, true);
assert.deepEqual(compile(template, 1000, { startDate: "2025-01-01" }), [
  { date: "2025-07-01", amount: "500" },
  { date: "2025-10-01", amount: "250" },
  { date: "2026-01-01", amount: "250" },
]);
`;

// --- environment -----------------------------------------------------------

/** Whether `path` is `dir` itself or sits somewhere below it. */
function isWithin(dir: string, path: string): boolean {
  const rel = relative(dir, path);
  return rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel);
}

/**
 * A PATH with every entry inside `repoRoot` removed, and every relative entry
 * too, since what those name depends on the directory a command runs in (an empty
 * entry means the current directory). `pnpm <script>` puts the repo's own
 * `node_modules/.bin` on PATH, and that holds `tsc`, `rimraf` and `vitest`: left
 * there, an engine package that forgot to declare one of them would still find it.
 */
export function pathOutsideRepo(path: string, repoRoot: string): string {
  return path
    .split(delimiter)
    .filter((entry) => isAbsolute(entry) && !isWithin(repoRoot, resolve(entry)))
    .join(delimiter);
}

function isolatedEnv(
  env: NodeJS.ProcessEnv,
  repoRoot: string,
): NodeJS.ProcessEnv {
  const isolated: NodeJS.ProcessEnv = {
    ...env,
    PATH: pathOutsideRepo(env.PATH ?? "", repoRoot),
  };
  // NODE_PATH adds directories to Node's module lookup, which could lead back
  // into the repo.
  delete isolated.NODE_PATH;
  return isolated;
}

// --- commands --------------------------------------------------------------

/** Runs a command and returns its stdout; throws with its output if it fails. */
type Run = (command: string, args: string[], cwd: string) => string;

function runner(env: NodeJS.ProcessEnv): Run {
  return (command, args, cwd) => {
    const result = spawnSync(command, args, {
      cwd,
      env,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "pipe"],
      maxBuffer: 64 * 1024 * 1024,
    });
    if (result.error) throw result.error;
    if (result.status !== 0) {
      const ending =
        result.status === null
          ? `was killed by ${result.signal}`
          : `exited with code ${result.status}`;
      throw new Error(
        `${result.stdout}${result.stderr}\n\`${[command, ...args].join(" ")}\` ${ending}`,
      );
    }
    return result.stdout;
  };
}

// --- the copy --------------------------------------------------------------

// Git supplies the file list, tracked files plus new ones not ignored, so
// `node_modules` and earlier build output never reach the copy. It still lists a
// tracked file that has been deleted but not committed; those are skipped.
function engineFiles(repoRoot: string, run: Run): string[] {
  const listed = run(
    "git",
    [
      "ls-files",
      "-z",
      "--cached",
      "--others",
      "--exclude-standard",
      "--",
      MATH_DIR,
      CORE_DIR,
    ],
    repoRoot,
  );
  return listed
    .split("\0")
    .filter(Boolean)
    .filter((file) =>
      lstatSync(join(repoRoot, file), { throwIfNoEntry: false }),
    );
}

function fillCopy(repoRoot: string, copyRoot: string, files: string[]): void {
  for (const file of [...ROOT_FILES, ...files]) {
    // Keep a symlink's own target text. By default Node rewrites it to an
    // absolute path, which would lead back into the repo.
    cpSync(join(repoRoot, file), join(copyRoot, file), {
      verbatimSymlinks: true,
    });
  }
  writeFileSync(join(copyRoot, "pnpm-workspace.yaml"), WORKSPACE_YAML);
}

// --- steps -----------------------------------------------------------------

// Passing `--listFilesOnly` through the package's own `typecheck` script asks
// the compiler which files that script really covers, whichever config it names.
function assertTypecheckCovers(
  packageDir: string,
  copyRoot: string,
  files: string[],
  run: Run,
): void {
  const covered = new Set(
    run(
      "pnpm",
      ["--silent", "run", "typecheck", "--listFilesOnly"],
      join(copyRoot, packageDir),
    )
      .split("\n")
      .map((line) => resolve(line.trim())),
  );
  const missing = files.filter(
    (file) =>
      (file.startsWith(`${packageDir}/src/`) ||
        file.startsWith(`${packageDir}/tests/`)) &&
      /\.[cm]?tsx?$/.test(file) &&
      !covered.has(join(copyRoot, file)),
  );
  if (missing.length > 0) {
    throw new Error(
      `The typecheck script in ${packageDir} does not cover:\n` +
        missing.map((file) => `  ${file}`).join("\n"),
    );
  }
}

interface Step {
  name: string;
  run: () => void;
}

function engineSteps(copyRoot: string, files: string[], run: Run): Step[] {
  const math = join(copyRoot, MATH_DIR);
  const core = join(copyRoot, CORE_DIR);
  const script = (name: string, script: string, cwd: string): Step => ({
    name,
    run: () => void run("pnpm", ["run", script], cwd),
  });

  return [
    // Every dependency the two packages declare is available without the rest of
    // the workspace, at the versions the repo's lockfile pins.
    {
      name: "install",
      run: () => void run("pnpm", ["install", "--frozen-lockfile"], copyRoot),
    },
    // Math goes first because core reads it through its built output.
    script("build math", "build", math),
    // Core's bundler only warns about an import it can't resolve, so a passing
    // build doesn't show core's source is clean. The typecheck below does.
    script("build core", "build", core),
    // Neither the source nor the tests import anything missing from the copy,
    // types included. Running the tests can't show that for types, because
    // vitest strips them.
    script("typecheck math", "typecheck", math),
    script("typecheck core", "typecheck", core),
    // The two typechecks above looked at every source and test file, so a
    // narrowed `include` can't quietly turn them into a check of less.
    {
      name: "typecheck coverage",
      run: () => {
        assertTypecheckCovers(MATH_DIR, copyRoot, files, run);
        assertTypecheckCovers(CORE_DIR, copyRoot, files, run);
      },
    },
    // The tests pass, so nothing reaches for the rest of the repo at run time.
    script("test math", "test", math),
    script("test core", "test", core),
    // The built compiler works for a CommonJS consumer. The script sits inside
    // core because a package can require itself by name, through the same
    // `exports` map a consumer would use. Current Node can load an ES module
    // through `require`, which would hide a missing CommonJS build, so the flag
    // turns that off, as on the older Node versions core supports.
    {
      name: "load core from CommonJS",
      run: () => {
        const file = join(core, "load-from-commonjs.cjs");
        writeFileSync(file, COMMONJS_SCRIPT);
        run(process.execPath, ["--no-experimental-require-module", file], core);
      },
    },
  ];
}

// --- CLI -------------------------------------------------------------------

function main(): number {
  const repoRoot = realpathSync(fileURLToPath(new URL("..", import.meta.url)));
  const run = runner(isolatedEnv(process.env, repoRoot));

  // Resolve symlinks (the system temp directory is one on macOS) so the paths
  // below match the ones the compiler reports.
  const tempRoot = realpathSync(tmpdir());
  // Node looks for `node_modules` in every parent directory, so a copy inside
  // the repo would find the repo's.
  if (isWithin(repoRoot, tempRoot)) {
    console.error(`The temp directory is inside the repo: ${tempRoot}`);
    return 1;
  }
  const copyRoot = mkdtempSync(join(tempRoot, "vestlang-engine-isolated-"));

  let current = "copy the engine";
  try {
    const files = engineFiles(repoRoot, run);
    fillCopy(repoRoot, copyRoot, files);

    current = "find pnpm";
    const pnpmVersion = run("pnpm", ["--version"], copyRoot).trim();
    console.log(
      `Checking the engine in ${copyRoot} (node ${process.version}, pnpm ${pnpmVersion})`,
    );

    for (const step of engineSteps(copyRoot, files, run)) {
      current = step.name;
      const started = performance.now();
      step.run();
      const seconds = ((performance.now() - started) / 1000).toFixed(1);
      console.log(`  ok  ${step.name} (${seconds}s)`);
    }
  } catch (err) {
    console.error(err instanceof Error ? err.message : err);
    console.error(
      `\nThe engine does not stand alone: step "${current}" failed.\n` +
        `The copy is still at ${copyRoot}`,
    );
    return 1;
  }

  rmSync(copyRoot, { recursive: true, force: true });
  console.log(
    "The engine installs, builds, typechecks and passes its tests with nothing else from the repo.",
  );
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exit(main());
}
