import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { defineConfig } from "tsdown";

const read = (url: URL) => readFileSync(url, "utf8");

const { version } = JSON.parse(
  read(new URL("../mcp-server/package.json", import.meta.url)),
) as { version: string };

// Throws, and so fails the build, when git can't answer: a bundle that doesn't
// know its commit shouldn't exist.
const commit = execFileSync("git", ["rev-parse", "--short", "HEAD"], {
  cwd: import.meta.dirname,
  encoding: "utf8",
}).trim();

const vestlangLicense = read(new URL("../mcp-server/LICENSE", import.meta.url));
const zodLicense = read(
  new URL("LICENSE", import.meta.resolve("zod/package.json")),
);

const notices = `vestlang

${vestlangLicense.trim()}

This file includes zod (https://zod.dev), under its own license:

${zodLicense.trim()}`;

const licenseHeader = `/*\n${notices.replace(/^.*$/gm, (line) => ` * ${line}`.trimEnd())}\n */`;

export default defineConfig({
  entry: { vestlang: "src/main.ts" },
  format: ["esm"],
  platform: "node",
  target: "node18",
  dts: false,
  clean: true,
  banner: licenseHeader,
  // zod declares no side effects, but loading it installs its English error
  // messages. Tree-shaken away, every schema failure reads just "Invalid input".
  // The second module does the installing; the first is the only path to it.
  treeshake: {
    moduleSideEffects: [
      {
        test: /\/zod\/(index|v4\/classic\/external)\.js$/,
        sideEffects: true,
      },
    ],
  },
  define: {
    __VESTLANG_VERSION__: JSON.stringify(version),
    __VESTLANG_COMMIT__: JSON.stringify(commit),
  },
  deps: {
    alwaysBundle: [/^@vestlang\//, "zod"],
    // Bundling anything else from npm means shipping its license too, so a new
    // dependency fails the build until it is listed here and in the header.
    onlyBundle: ["zod"],
  },
});
