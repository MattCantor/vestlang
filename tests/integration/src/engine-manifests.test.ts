// The math package and the compiler are meant to be usable without the rest of
// vestlang, so neither may lean on a vestlang package beyond the one listed here.
// Dev dependencies count: a test that needs vestlang's helpers ties the package to
// them just as firmly.
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";

const DEPENDENCY_FIELDS = [
  "dependencies",
  "devDependencies",
  "peerDependencies",
  "optionalDependencies",
] as const;

type Manifest = Partial<
  Record<(typeof DEPENDENCY_FIELDS)[number], Record<string, string>>
>;

const vestlangDependencies = (pkg: string): string[] => {
  const manifest = JSON.parse(
    readFileSync(
      new URL(`../../../packages/${pkg}/package.json`, import.meta.url),
      "utf8",
    ),
  ) as Manifest;
  const names = DEPENDENCY_FIELDS.flatMap((field) =>
    Object.keys(manifest[field] ?? {}),
  );
  return [...new Set(names)].filter((name) => name.startsWith("@vestlang/"));
};

it("the math package depends on no vestlang package", () => {
  expect(vestlangDependencies("vesting-math")).toEqual([]);
});

it("the compiler depends on the math package and no other vestlang package", () => {
  expect(vestlangDependencies("core")).toEqual(["@vestlang/vesting-math"]);
});
