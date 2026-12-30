import { defineConfig } from "tsdown";

// @vestlang/types holds the types vestlang's packages share, plus a few constant
// lists and patterns that go with them. Its own declarations are bundled into a
// single `dist/index.d.ts` with no relative re-exports across files, so that a
// published package such as @vestlang/vestlang can fold them into its own `.d.ts`.
//
// Three imports stay in that file: OCF's types, the grant runtime types from
// @vestlang/core, and `Fraction` from @vestlang/vesting-math. A published package
// folds in the last as well, since vesting-math isn't on npm.
export default defineConfig({
  entry: ["src/index.ts"],
  format: ["esm"],
  dts: true,
  fixedExtension: false,
  clean: true,
});
