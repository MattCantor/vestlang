import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";

// The table is meant for any surface, so the MCP SDK stays out of this package.
// pnpm won't resolve a package that isn't declared, which makes the manifest the
// one place to check.
describe("the package manifest", () => {
  it("does not depend on the MCP SDK", () => {
    const manifest = JSON.parse(
      readFileSync(new URL("../package.json", import.meta.url), "utf8"),
    ) as Record<string, unknown>;

    const declared = Object.entries(manifest)
      .filter(([field]) => /dependencies$/i.test(field))
      .flatMap(([, deps]) => Object.keys(deps as Record<string, string>));

    expect(declared).toContain("zod");
    expect(declared).not.toContain("@modelcontextprotocol/sdk");
  });
});
