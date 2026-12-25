import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import {
  collectSpecifiers,
  matchAll,
} from "../../../scripts/lib/workspace.mjs";
import { BUNDLE } from "./bundle.js";

const bundle = readFileSync(BUNDLE, "utf8");

describe("the bundle's text", () => {
  it("imports nothing but Node's own modules", () => {
    const specifiers = [
      ...collectSpecifiers(bundle),
      // How the bundler spells a CommonJS require it couldn't inline.
      ...matchAll(bundle, /\b__require\s*\(\s*["'`]([^"'`]+)["'`]/g),
    ];
    expect(specifiers).not.toHaveLength(0);
    expect(specifiers.filter((s) => !s.startsWith("node:"))).toEqual([]);
  });

  it("opens with the licenses of vestlang and zod", () => {
    const squash = (text: string) => text.replace(/\s+/g, " ").trim();
    const comment = /^\/\*([\s\S]*?)\*\//.exec(bundle)?.[1] ?? "";
    const header = squash(comment.replace(/^ \*/gm, ""));

    const license = readFileSync(
      new URL("../../mcp-server/LICENSE", import.meta.url),
      "utf8",
    );
    expect(header).toContain(squash(license));
    expect(header).toMatch(/Copyright \(c\) \d+ Colin McDonnell/);
  });
});
