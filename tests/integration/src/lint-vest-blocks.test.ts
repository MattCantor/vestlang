// Covers scripts/lint-vest-blocks.mts: the formatter, and the script as run under
// plain `node`.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { lintMarkdown } from "@vestlang/linter";
import { formatVestDiagnostics } from "../../../scripts/lint-vest-blocks.mjs";

const script = resolve(
  dirname(fileURLToPath(import.meta.url)),
  "../../../scripts/lint-vest-blocks.mts",
);

// The misspelled unit is reported at the OVER clause: line 7 of the file, and
// column 5 once the fence's own indent is counted.
const syntaxError = `# Schedules

- A list item with an indented block:

  \`\`\`vest
  VEST FROM DATE 2025-01-01
    OVER 4 YEARS EVERY 1 MONHT
  \`\`\`
`;

const valid = `\`\`\`vest
VEST FROM DATE 2025-01-01 OVER 4 YEARS EVERY 1 MONTH
\`\`\`
`;

const underAllocated = `\`\`\`vest
1/3 VEST FROM DATE 2025-01-01 OVER 1 YEAR EVERY 3 MONTHS
\`\`\`
`;

describe("formatVestDiagnostics", () => {
  it("gives a syntax error's position in the file, not in the block", () => {
    const lines = formatVestDiagnostics(syntaxError, "docs/page.md");
    expect(lines).toHaveLength(1);
    // `.` stops at a newline, so this also holds the message to one line.
    expect(lines[0]).toMatch(/^docs\/page\.md:7:5: error: syntax-error: .+$/);
  });

  it("leaves out findings that have no exact position", () => {
    expect(lintMarkdown(underAllocated)).toEqual([
      expect.objectContaining({ precise: false }),
    ]);
    expect(formatVestDiagnostics(underAllocated, "page.md")).toEqual([]);
  });
});

describe("running the script with node", () => {
  let dir: string;

  beforeAll(() => {
    dir = mkdtempSync(join(tmpdir(), "vestlang-lint-blocks-"));
    mkdirSync(join(dir, "docs"));
    writeFileSync(join(dir, "docs", "broken.md"), syntaxError);
    writeFileSync(join(dir, "docs", "valid.md"), valid);
  });

  afterAll(() => {
    rmSync(dir, { recursive: true, force: true });
  });

  // Every run starts in the temp directory, well away from the repo root.
  const run = (...args: string[]) =>
    spawnSync(process.execPath, [script, ...args], {
      cwd: dir,
      encoding: "utf8",
    });

  it("prints a syntax error under the relative path it was given", () => {
    const { status, stdout } = run("docs/broken.md");
    expect(status).toBe(0);
    expect(stdout).toMatch(/^docs\/broken\.md:7:5: error: syntax-error: .+\n$/);
  });

  it("prints nothing for a file whose blocks are valid", () => {
    const { status, stdout } = run("docs/valid.md");
    expect(status).toBe(0);
    expect(stdout).toBe("");
  });

  it.each([
    ["the file does not exist", ["docs/missing.md"]],
    ["no path is given", []],
  ])("exits 2 with one line on stderr when %s", (_case, args) => {
    const { status, stdout, stderr } = run(...args);
    expect(status).toBe(2);
    expect(stdout).toBe("");
    expect(stderr).toMatch(/^.+\n$/);
  });
});
