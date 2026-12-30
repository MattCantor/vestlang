// Exercises the guard's judgement and its I/O wiring: the pure violation finder
// against synthesized change sets, the frontmatter parser against real changeset
// text, and the CLI core driven through its injectable git seam with canned diff
// output — so the base-handling, the stdout→file parse, and the changeset read all
// run for real, with no live git anywhere in this suite (the Release workflow runs
// it under a shallow checkout).
import { describe, expect, it } from "vitest";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  BaseRefError,
  findChangesetGuardViolations,
  MCP_SERVER,
  parseChangesetNames,
  run,
  runGuard,
  SKILL,
  type GuardedPackage,
} from "../../../scripts/check-mcp-changeset.mjs";
import { type SpawnLike } from "../../../scripts/lib/workspace.mjs";
import { jobBlock } from "./workflow-text.js";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

const GUARDED: GuardedPackage[] = [
  {
    name: "@vestlang/vesting-math",
    dir: "packages/vesting-math",
    sourceDirs: ["src"],
    artifact: "server",
  },
  {
    name: "@vestlang/render",
    dir: "packages/render",
    sourceDirs: ["src"],
    artifact: "server",
  },
  {
    name: MCP_SERVER,
    dir: "apps/mcp-server",
    sourceDirs: ["src"],
    artifact: "server",
  },
  {
    name: SKILL,
    dir: "apps/skill",
    sourceDirs: ["src", "skill", "scripts"],
    artifact: "skill",
  },
];

const SKILL_SOURCES = [
  "apps/skill/src/runner.ts",
  "apps/skill/skill/SKILL.md",
  "apps/skill/scripts/assemble.ts",
];

describe("findChangesetGuardViolations", () => {
  it("flags a guarded engine src change with no mcp-server changeset", () => {
    const violations = findChangesetGuardViolations({
      changedFiles: ["packages/vesting-math/src/allocate.ts"],
      guarded: GUARDED,
      changesetNames: new Set(),
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].package).toBe("@vestlang/vesting-math");
  });

  it("flags mcp-server's own src change with no mcp-server changeset", () => {
    const violations = findChangesetGuardViolations({
      changedFiles: ["apps/mcp-server/src/index.ts"],
      guarded: GUARDED,
      changesetNames: new Set(),
    });
    expect(violations.map((v) => v.package)).toEqual([MCP_SERVER]);
  });

  it("still flags when a changeset names only other packages", () => {
    const violations = findChangesetGuardViolations({
      changedFiles: ["packages/vesting-math/src/allocate.ts"],
      guarded: GUARDED,
      changesetNames: new Set(["@vestlang/vestlang", "@vestlang/core"]),
    });
    expect(violations).toHaveLength(1);
    expect(violations[0].package).toBe("@vestlang/vesting-math");
  });

  it("passes once a changeset names mcp-server", () => {
    const violations = findChangesetGuardViolations({
      changedFiles: [
        "packages/vesting-math/src/allocate.ts",
        "apps/mcp-server/src/index.ts",
      ],
      guarded: GUARDED,
      changesetNames: new Set([MCP_SERVER]),
    });
    expect(violations).toEqual([]);
  });

  it.each(SKILL_SOURCES)(
    "flags %s with no mcp-server changeset, and passes with one",
    (file) => {
      const judge = (changesetNames: Set<string>) =>
        findChangesetGuardViolations({
          changedFiles: [file],
          guarded: GUARDED,
          changesetNames,
        }).map((v) => v.package);
      expect(judge(new Set())).toEqual([SKILL]);
      expect(judge(new Set([MCP_SERVER]))).toEqual([]);
    },
  );

  const inertChanges: [string, string[]][] = [
    [
      "a guarded package's non-src files",
      [
        "packages/vesting-math/README.md",
        "packages/vesting-math/package.json",
        "packages/vesting-math/tests/allocate.test.ts",
      ],
    ],
    [
      "a non-guarded package's src",
      [
        "packages/prettier-plugin-vestlang/src/index.ts",
        "apps/cli/src/main.ts",
        "packages/vestlang/src/index.ts",
      ],
    ],
    [
      "the skill's tests and manifest",
      ["apps/skill/tests/runner.test.ts", "apps/skill/package.json"],
    ],
    [
      "files outside any package",
      ["scripts/check-mcp-changeset.mts", ".github/workflows/ci.yml"],
    ],
    [
      "a dir whose prefix collides with a guarded package",
      ["packages/render-x/src/index.ts"],
    ],
  ];

  it.each(inertChanges)("passes for %s", (_label, changedFiles) => {
    expect(
      findChangesetGuardViolations({
        changedFiles,
        guarded: GUARDED,
        changesetNames: new Set(),
      }),
    ).toEqual([]);
  });
});

describe("parseChangesetNames", () => {
  it("reads a frontmatter name at any bump type", () => {
    expect(
      parseChangesetNames(`---\n"${MCP_SERVER}": patch\n---\n\nA fix.\n`),
    ).toEqual([MCP_SERVER]);
    expect(parseChangesetNames(`---\n"${MCP_SERVER}": major\n---\n`)).toEqual([
      MCP_SERVER,
    ]);
  });

  it("reads mcp-server alongside other names", () => {
    expect(
      parseChangesetNames(
        `---\n"@vestlang/core": minor\n"${MCP_SERVER}": patch\n---\n`,
      ),
    ).toEqual(["@vestlang/core", MCP_SERVER]);
  });

  it("reads only the other names when mcp-server is absent", () => {
    expect(
      parseChangesetNames(`---\n"@vestlang/vestlang": minor\n---\n`),
    ).toEqual(["@vestlang/vestlang"]);
  });

  it("ignores a mention in the prose body", () => {
    const contents = `---\n"@vestlang/vestlang": minor\n---\n\nThis also refreshes ${MCP_SERVER} downstream.\n`;
    expect(parseChangesetNames(contents)).toEqual(["@vestlang/vestlang"]);
  });

  it("yields nothing for a file with no frontmatter", () => {
    expect(parseChangesetNames(`# Changesets\n\nHello and welcome!\n`)).toEqual(
      [],
    );
    expect(parseChangesetNames("")).toEqual([]);
  });
});

// A git runner that answers rev-parse with a fixed sha and diff with a canned
// file list — the shape the injectable seam accepts, so the CLI's real base and
// parse code runs.
function cannedGit(diffStdout: string): SpawnLike {
  return (_command, args) =>
    args[0] === "diff"
      ? { status: 0, stdout: diffStdout, stderr: "" }
      : { status: 0, stdout: "cafef00d\n", stderr: "" };
}

describe("runGuard through the real seams", () => {
  function withChangesetDir(body: (dir: string) => void): void {
    const dir = mkdtempSync(join(tmpdir(), "mcp-changeset-"));
    try {
      body(dir);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  it("fails, naming the package, when guarded src changed and no changeset names mcp-server", () => {
    withChangesetDir((changesetDir) => {
      writeFileSync(
        join(changesetDir, "feature.md"),
        `---\n"@vestlang/vestlang": minor\n---\n\nAn umbrella feature.\n`,
      );
      // A frontmatter-less file must be tolerated, not read as a name.
      writeFileSync(
        join(changesetDir, "README.md"),
        `# Changesets\n\nHello.\n`,
      );

      const outcome = runGuard({
        repoRoot,
        changesetDir,
        gitCwd: repoRoot,
        spawn: cannedGit("packages/vesting-math/src/allocate.ts\n"),
        env: {},
      });

      expect(outcome.ok).toBe(false);
      expect(outcome.message).toContain("@vestlang/vesting-math");
    });
  });

  it("passes when a changeset in the directory names mcp-server", () => {
    withChangesetDir((changesetDir) => {
      writeFileSync(
        join(changesetDir, "publish.md"),
        `---\n"${MCP_SERVER}": minor\n---\n\nPublish the server.\n`,
      );
      const outcome = runGuard({
        repoRoot,
        changesetDir,
        gitCwd: repoRoot,
        spawn: cannedGit("packages/vesting-math/src/allocate.ts\n"),
        env: {},
      });
      expect(outcome.ok).toBe(true);
    });
  });

  // The whole report, for the given changed files and no changesets.
  function reportFor(...changedFiles: string[]): string {
    let message = "";
    withChangesetDir((changesetDir) => {
      const outcome = runGuard({
        repoRoot,
        changesetDir,
        gitCwd: repoRoot,
        spawn: cannedGit(`${changedFiles.join("\n")}\n`),
        env: {},
      });
      expect(outcome.ok).toBe(false);
      message = outcome.message;
    });
    return message;
  }

  const ENGINE_REASON = /bundled engine src changed/i;
  const STALE_SERVER = /published server would ship a stale bundle/;
  const SKILL_REASON = /skill source changed/i;
  const STALE_SKILL = /skill zip would not be rebuilt/;

  it.each(SKILL_SOURCES)("blames only the skill zip for %s", (file) => {
    const report = reportFor(file);
    expect(report).toContain(SKILL);
    expect(report).toMatch(SKILL_REASON);
    expect(report).toMatch(STALE_SKILL);
    expect(report).toContain(`Add a changeset naming ${MCP_SERVER}`);
    expect(report).not.toMatch(/engine|stale|npx/i);
  });

  it("blames only the server for an engine change", () => {
    const report = reportFor("packages/vesting-math/src/allocate.ts");
    expect(report).toMatch(ENGINE_REASON);
    expect(report).toMatch(STALE_SERVER);
    expect(report).not.toMatch(/skill/i);
  });

  it("gives both reasons when the engine and the skill changed", () => {
    const report = reportFor(
      "packages/vesting-math/src/allocate.ts",
      "apps/skill/skill/SKILL.md",
    );
    expect(report).toMatch(/bundled engine src and skill source changed/i);
    expect(report).toMatch(STALE_SERVER);
    expect(report).toMatch(STALE_SKILL);
  });

  it("fails distinctly when the base ref can't be resolved", () => {
    const failingRevParse: SpawnLike = (_command, args) =>
      args[0] === "rev-parse"
        ? { status: 1, stdout: "", stderr: "fatal: bad revision" }
        : { status: 0, stdout: "", stderr: "" };
    const call = () =>
      runGuard({
        repoRoot,
        changesetDir: join(repoRoot, ".changeset"),
        gitCwd: repoRoot,
        spawn: failingRevParse,
        env: {},
      });
    expect(call).toThrow(BaseRefError);
    expect(call).toThrow(/cannot resolve base ref/);
  });

  // `run` maps an outcome to the process exit code the CLI hands to
  // `process.exit`. These pin that mapping directly — a flip to always-0 would
  // otherwise pass every seam-level assertion above.
  it("exits 1, reporting the package, on a violation", () => {
    withChangesetDir((changesetDir) => {
      writeFileSync(
        join(changesetDir, "feature.md"),
        `---\n"@vestlang/vestlang": minor\n---\n\nAn umbrella feature.\n`,
      );
      let reported = "";
      const code = run({
        repoRoot,
        changesetDir,
        gitCwd: repoRoot,
        spawn: cannedGit("packages/vesting-math/src/allocate.ts\n"),
        argv: [],
        env: {},
        log: () => {},
        logError: (message) => (reported = message),
      });
      expect(code).toBe(1);
      expect(reported).toContain("@vestlang/vesting-math");
    });
  });

  it("exits 1, reporting the cause, when the base ref can't be resolved", () => {
    const failingRevParse: SpawnLike = (_command, args) =>
      args[0] === "rev-parse"
        ? { status: 1, stdout: "", stderr: "fatal: bad revision" }
        : { status: 0, stdout: "", stderr: "" };
    let reported = "";
    const code = run({
      repoRoot,
      changesetDir: join(repoRoot, ".changeset"),
      gitCwd: repoRoot,
      spawn: failingRevParse,
      argv: [],
      env: {},
      log: () => {},
      logError: (message) => (reported = message),
    });
    expect(code).toBe(1);
    expect(reported).toMatch(/cannot resolve base ref/);
  });

  it("exits 0 when a changeset in the directory names mcp-server", () => {
    withChangesetDir((changesetDir) => {
      writeFileSync(
        join(changesetDir, "publish.md"),
        `---\n"${MCP_SERVER}": minor\n---\n\nPublish the server.\n`,
      );
      const code = run({
        repoRoot,
        changesetDir,
        gitCwd: repoRoot,
        spawn: cannedGit("packages/vesting-math/src/allocate.ts\n"),
        argv: [],
        env: {},
        log: () => {},
        logError: () => {},
      });
      expect(code).toBe(0);
    });
  });
});

describe("ci.yml wires the guard into the required check job", () => {
  // Scoped to the job so these still hold if a second job is added later.
  const checkJob = jobBlock("ci.yml", "check");

  it("checks out full history so the base ref is diffable", () => {
    expect(checkJob).toContain("actions/checkout");
    expect(checkJob).toContain("fetch-depth: 0");
  });

  it("runs the guard, gated to pull_request events", () => {
    expect(checkJob).toContain("pnpm check:mcp-changeset");
    expect(checkJob).toContain(
      "if: ${{ github.event_name == 'pull_request' }}",
    );
  });
});
