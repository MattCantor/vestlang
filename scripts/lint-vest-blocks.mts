// Lints the ```vest code blocks in one markdown file and prints each syntax error
// in a format an editor linter can parse, with the path as it was given:
//
//   <file>:<line>:<column>: <severity>: <ruleId>: <message>
//
// Usage: node scripts/lint-vest-blocks.mts <markdown-file>
//
// Exits 0 whether or not it found anything, and 2 if the file can't be read.
// Imports the built linter, so run `pnpm build` first.

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { lintMarkdown } from "@vestlang/linter";

/**
 * One line per syntax error, with `file` as the path label. Other findings are
 * only known to the block's first line, so they're dropped: a marker on the
 * wrong line is worse than none.
 */
export function formatVestDiagnostics(source: string, file: string): string[] {
  return lintMarkdown(source)
    .filter((d) => d.precise)
    .map((d) => {
      const message = d.message.replace(/\s+/g, " ");
      return `${file}:${d.line}:${d.column}: ${d.severity}: ${d.ruleId}: ${message}`;
    });
}

function main(file: string | undefined): number {
  if (!file) {
    console.error("Usage: node scripts/lint-vest-blocks.mts <markdown-file>");
    return 2;
  }
  let source: string;
  try {
    source = readFileSync(file, "utf8");
  } catch (err) {
    console.error(`Cannot read ${file}: ${(err as Error).message}`);
    return 2;
  }
  for (const line of formatVestDiagnostics(source, file)) console.log(line);
  return 0;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  process.exitCode = main(process.argv[2]);
}
