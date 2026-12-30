// The guard watches whatever the mcp-server actually bundles, derived — never a
// frozen list. These pin the derivation two ways: against the real workspace (the
// closure and the guarded set it yields today) and over synthetic manifests (that
// the walk is genuinely dynamic and follows devDependency edges as well as
// dependency edges).
import { describe, expect, it } from "vitest";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import {
  bundledClosure,
  graphFromManifests,
  guardedPackages,
  importSeeds,
  workspaceGraph,
  type ManifestFacts,
  type WorkspaceGraph,
} from "../../../scripts/check-mcp-changeset.mjs";

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), "../../..");

// The engine packages tsdown inlines into the published mcp-server bundle.
const BUNDLED_ENGINE = [
  "conditions",
  "core",
  "dsl",
  "evaluator",
  "inferrer",
  "linter",
  "normalizer",
  "pipeline",
  "recover",
  "render",
  "tools",
  "types",
  "utils",
  "vesting-math",
  "walk",
].map((name) => `@vestlang/${name}`);

describe("derivation over the real workspace", () => {
  it("closes the mcp-server import seed onto exactly the bundled engine packages", () => {
    const closure = bundledClosure(
      workspaceGraph(repoRoot),
      importSeeds(repoRoot),
    );
    expect(new Set(closure)).toEqual(new Set(BUNDLED_ENGINE));
  });

  it("guards the bundled engine, mcp-server and the skill, and never the umbrella", () => {
    const guarded = new Set(guardedPackages(repoRoot).map((pkg) => pkg.name));
    expect(guarded).toEqual(
      new Set([...BUNDLED_ENGINE, "@vestlang/mcp-server", "@vestlang/skill"]),
    );
    expect(guarded.has("@vestlang/vestlang")).toBe(false);
  });

  it("watches src everywhere, and the skill's instructions and build script too", () => {
    const folders = guardedPackages(repoRoot).flatMap((pkg) =>
      pkg.sourceDirs.map((sourceDir) => ({
        artifact: pkg.artifact,
        path: `${pkg.dir}/${sourceDir}`,
      })),
    );
    const watchedFor = (artifact: string) =>
      folders.filter((f) => f.artifact === artifact).map((f) => f.path);

    expect(new Set(watchedFor("skill"))).toEqual(
      new Set(["apps/skill/src", "apps/skill/skill", "apps/skill/scripts"]),
    );
    expect(new Set(watchedFor("server"))).toEqual(
      new Set([
        "apps/mcp-server/src",
        ...BUNDLED_ENGINE.map(
          (name) => `packages/${name.slice("@vestlang/".length)}/src`,
        ),
      ]),
    );
    // A renamed folder would otherwise go unwatched without a word.
    const missing = folders.filter((f) => !existsSync(join(repoRoot, f.path)));
    expect(missing).toEqual([]);
  });
});

describe("derivation is dynamic", () => {
  it("grows the closure when a seeded package gains a dep edge", () => {
    const without = graphFromManifests([
      { name: "@vestlang/a", dir: "packages/a" },
      { name: "@vestlang/b", dir: "packages/b" },
    ]);
    expect(new Set(bundledClosure(without, ["@vestlang/a"]))).toEqual(
      new Set(["@vestlang/a"]),
    );

    const facts: ManifestFacts[] = [
      { name: "@vestlang/a", dir: "packages/a", dependencies: ["@vestlang/b"] },
      { name: "@vestlang/b", dir: "packages/b" },
    ];
    const withEdge: WorkspaceGraph = graphFromManifests(facts);
    expect(new Set(bundledClosure(withEdge, ["@vestlang/a"]))).toEqual(
      new Set(["@vestlang/a", "@vestlang/b"]),
    );
  });

  it("shrinks the closure when the edge is removed", () => {
    const withEdge = graphFromManifests([
      { name: "@vestlang/a", dir: "packages/a", dependencies: ["@vestlang/b"] },
      { name: "@vestlang/b", dir: "packages/b" },
    ]);
    expect(bundledClosure(withEdge, ["@vestlang/a"])).toContain("@vestlang/b");

    const without = graphFromManifests([
      { name: "@vestlang/a", dir: "packages/a" },
      { name: "@vestlang/b", dir: "packages/b" },
    ]);
    expect(bundledClosure(without, ["@vestlang/a"])).not.toContain(
      "@vestlang/b",
    );
  });

  it("follows a devDependency-only edge into the closure", () => {
    // b is reachable from a solely through devDependencies — the inline edge a
    // future engine package could hide behind. Fold devDeps or miss it.
    const graph = graphFromManifests([
      {
        name: "@vestlang/a",
        dir: "packages/a",
        devDependencies: ["@vestlang/b"],
      },
      { name: "@vestlang/b", dir: "packages/b" },
    ]);
    expect(new Set(bundledClosure(graph, ["@vestlang/a"]))).toEqual(
      new Set(["@vestlang/a", "@vestlang/b"]),
    );
  });

  it("excludes a package nothing bundled depends on", () => {
    const graph = graphFromManifests([
      { name: "@vestlang/a", dir: "packages/a", dependencies: ["@vestlang/b"] },
      { name: "@vestlang/b", dir: "packages/b" },
      { name: "@vestlang/orphan", dir: "packages/orphan" },
    ]);
    expect(bundledClosure(graph, ["@vestlang/a"])).not.toContain(
      "@vestlang/orphan",
    );
  });
});
