// Pins the names this package exports. Adding or removing one, type or value, means
// editing the lists below, so a change to the surface always shows up in review.

import { fileURLToPath } from "node:url";
import ts from "typescript";
import { describe, expect, it } from "vitest";

const VALUES = [
  "CONTINGENT_START_SENTINEL",
  "assertValidVestingRuntime",
  "assertValidVestingScheduleTemplate",
  "compile",
  "compileWithProvenance",
  "isContingentStartSentinel",
  "statementAnchors",
  "templateAllocation",
  "validateTemplateAllocatable",
  "validateVestingRuntime",
  "validateVestingScheduleTemplate",
];

const TYPES = [
  "AllocatableValidationResult",
  "CompiledContribution",
  "CompiledInstallment",
  "CompiledWithProvenance",
  "EventFiring",
  "OCFVestingStatement",
  "RuntimeBase",
  "RuntimeValidationResult",
  "StatementAnchor",
  "StructuralValidationResult",
  "TemplateAllocation",
  "ValidationError",
  "VestingRuntime",
];

const pathTo = (relative: string): string =>
  fileURLToPath(new URL(relative, import.meta.url));

// The package's own compiler options decide how the index's import paths resolve,
// so read them from its tsconfig instead of repeating them here.
const readCompilerOptions = (): ts.CompilerOptions => {
  const parsed = ts.getParsedCommandLineOfConfigFile(
    pathTo("../tsconfig.json"),
    undefined,
    {
      ...ts.sys,
      onUnRecoverableConfigFileDiagnostic: (diagnostic) => {
        throw new Error(
          ts.flattenDiagnosticMessageText(diagnostic.messageText, "\n"),
        );
      },
    },
  );
  if (!parsed) throw new Error("could not read the package's tsconfig.json");
  return parsed.options;
};

const loadIndex = (): { checker: ts.TypeChecker; index: ts.SourceFile } => {
  const path = pathTo("../src/index.ts");
  const program = ts.createProgram([path], readCompilerOptions());
  const index = program.getSourceFile(path);
  if (!index) throw new Error(`could not load ${path}`);
  return { checker: program.getTypeChecker(), index };
};

// Every re-export is an alias; what it points at says whether it is a value. A
// value re-exported with `type` is gone at runtime, so it counts as a type here.
const isValue = (checker: ts.TypeChecker, symbol: ts.Symbol): boolean => {
  if (symbol.declarations?.some(ts.isTypeOnlyExportDeclaration)) return false;
  const target =
    symbol.flags & ts.SymbolFlags.Alias
      ? checker.getAliasedSymbol(symbol)
      : symbol;
  return (target.flags & ts.SymbolFlags.Value) !== 0;
};

// `export { a, type B } from "./c"` and nothing else: no star, no namespace, no
// declaration written in the index itself.
const isNamedReExport = (statement: ts.Statement): boolean =>
  ts.isExportDeclaration(statement) &&
  statement.moduleSpecifier !== undefined &&
  statement.exportClause !== undefined &&
  ts.isNamedExports(statement.exportClause);

describe("package exports", () => {
  // Built here rather than inside a test so that loading TypeScript's libraries on
  // a slow machine doesn't count against the per-test timeout.
  const { checker, index } = loadIndex();

  it("exports exactly the listed values and types", () => {
    const module = checker.getSymbolAtLocation(index);
    if (!module) throw new Error("the index is not a module");
    const symbols = checker.getExportsOfModule(module);
    const names = (wanted: ts.Symbol[]) => wanted.map((s) => s.name).sort();

    expect(names(symbols.filter((s) => isValue(checker, s)))).toEqual(VALUES);
    expect(names(symbols.filter((s) => !isValue(checker, s)))).toEqual(TYPES);
  });

  it("is written as a list of named re-exports", () => {
    const others = index.statements
      .filter((statement) => !isNamedReExport(statement))
      .map((statement) => statement.getText(index));

    expect(others).toEqual([]);
  });
});
