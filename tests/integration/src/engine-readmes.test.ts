// Keeps the READMEs of the two engine packages true: each documents exactly the names
// its package exports, and every TypeScript example in them runs.
//
// An export counts as documented when it has a heading of its own holding nothing but
// the name in backticks. Mentions in prose or in an example don't count.
import { execFile } from "node:child_process";
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";
import { core } from "@vestlang/vestlang";
import {
  ENGINE_EXPORTS,
  moduleReferences,
  type EnginePackage,
} from "../../../scripts/lib/engine-surface.mjs";

const REPO_ROOT = fileURLToPath(new URL("../../..", import.meta.url));
const ASSERT = "node:assert/strict";

const READMES: { pkg: EnginePackage; path: string }[] = [
  { pkg: "@vestlang/core", path: "packages/core/README.md" },
  { pkg: "@vestlang/vesting-math", path: "packages/vesting-math/README.md" },
];

// --- reading a README ------------------------------------------------------

interface Example {
  /** The line its opening fence is on, counting from 1. */
  line: number;
  code: string;
}

interface Readme {
  documented: string[];
  examples: Example[];
}

function readReadme(path: string): Readme {
  const documented: string[] = [];
  const examples: Example[] = [];
  let open:
    | { fence: string; language: string; line: number; body: string[] }
    | undefined;

  readFileSync(join(REPO_ROOT, path), "utf8")
    .split(/\r?\n/)
    .forEach((text, index) => {
      const fence = /^\s*(`{3,}|~{3,})\s*([\w-]*)/.exec(text);
      if (open) {
        // Only a bare fence of the same character, at least as long, closes a block.
        if (fence?.[1].startsWith(open.fence) && text.trim() === fence[1]) {
          if (/^(?:ts|typescript)$/i.test(open.language)) {
            examples.push({ line: open.line, code: open.body.join("\n") });
          }
          open = undefined;
        } else {
          open.body.push(text);
        }
      } else if (fence) {
        const [, marker, language] = fence;
        open = { fence: marker, language, line: index + 1, body: [] };
      } else {
        const heading = /^#{1,6}\s+`([^`]+)`\s*$/.exec(text);
        if (heading) documented.push(heading[1]);
      }
    });

  // Without this, an example that is never closed would be skipped in silence.
  if (open) throw new Error(`${path}:${open.line}: code block is never closed`);
  return { documented, examples };
}

// --- reading an example ----------------------------------------------------

const importedNames = (code: string, specifier: string): string[] =>
  moduleReferences({ path: "example.ts", content: code }).flatMap(
    (reference) =>
      reference.form === "named" && reference.specifier === specifier
        ? reference.names
        : [],
  );

/** Whether the code calls something it imported from `node:assert/strict`. */
function callsAssert(code: string): boolean {
  const source = ts.createSourceFile(
    "example.ts",
    code,
    ts.ScriptTarget.ES2022,
  );
  const imported = new Set<string>();
  for (const statement of source.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.moduleSpecifier.text !== ASSERT
    ) {
      continue;
    }
    const clause = statement.importClause;
    if (clause?.name) imported.add(clause.name.text);
    const bindings = clause?.namedBindings;
    if (bindings && ts.isNamespaceImport(bindings)) {
      imported.add(bindings.name.text);
    } else if (bindings) {
      for (const { name } of bindings.elements) imported.add(name.text);
    }
  }

  // Both `assert(…)` and `assert.equal(…)` count.
  const isAssertCall = (node: ts.Node): boolean => {
    if (!ts.isCallExpression(node)) return false;
    let callee: ts.Expression = node.expression;
    while (ts.isPropertyAccessExpression(callee)) callee = callee.expression;
    return ts.isIdentifier(callee) && imported.has(callee.text);
  };
  const search = (node: ts.Node): boolean =>
    isAssertCall(node) || (ts.forEachChild(node, search) ?? false);
  return search(source);
}

/**
 * Run an example and return what it printed on failure, or undefined if it finished.
 *
 * It goes to Node on stdin instead of through a temporary file, because another test
 * scans the repo for source files and could pick that file up. Running in the
 * package's own directory lets the example import the package by its published name.
 */
const run = (code: string, cwd: string): Promise<string | undefined> =>
  new Promise((resolve) => {
    const child = execFile(
      process.execPath,
      ["--input-type=module-typescript", "-"],
      { cwd, timeout: 30_000 },
      (error, _stdout, stderr) =>
        resolve(error ? stderr || error.message : undefined),
    );
    // If Node exits before reading its input, the callback above reports why.
    child.stdin?.on("error", () => {});
    child.stdin?.end(code);
  });

// --- the checks ------------------------------------------------------------

describe.each(READMES)("$path", ({ pkg, path }) => {
  const { documented, examples } = readReadme(path);

  it("documents exactly the names the package exports", () => {
    const listed = ENGINE_EXPORTS.filter((e) => e.package === pkg).map(
      (e) => e.name,
    );
    expect({
      missing: listed.filter((name) => !documented.includes(name)),
      extra: documented.filter((name) => !listed.includes(name)),
    }).toEqual({ missing: [], extra: [] });
  });

  it("has a runnable example", () => {
    expect(examples.length).toBeGreaterThan(0);
  });

  it.each(examples)(
    "the example at line $line runs",
    { timeout: 60_000 },
    async ({ line, code }) => {
      const at = `${path}:${line}`;
      expect(
        importedNames(code, pkg),
        `${at} imports nothing from ${pkg} by name`,
      ).not.toEqual([]);
      expect(callsAssert(code), `${at} never calls ${ASSERT}`).toBe(true);

      const failure = await run(code, dirname(join(REPO_ROOT, path)));
      if (failure !== undefined) throw new Error(`${at} failed:\n${failure}`);
    },
  );
});

describe("the @vestlang/core README", () => {
  it("has an example for every function", () => {
    const functions = ENGINE_EXPORTS.filter(
      ({ package: pkg, name }) =>
        pkg === "@vestlang/core" &&
        typeof core[name as keyof typeof core] === "function",
    ).map(({ name }) => name);
    // If the lookup found no functions, the comparison below would pass on nothing.
    expect(functions).toContain("compile");

    const imported = readReadme("packages/core/README.md").examples.flatMap(
      ({ code }) => importedNames(code, "@vestlang/core"),
    );
    expect(
      functions.filter((name) => !imported.includes(name)),
      "functions no example imports",
    ).toEqual([]);
  });
});
