// The names the engine exports, who may import each one, and a checker that holds
// the repo to both.
//
// The engine is two packages: the compiler, `@vestlang/core`, and the math under
// it, `@vestlang/vesting-math`. It is meant to stand on its own, so what it exports
// is kept short and agreed, and the rest of vestlang uses only that.
//
// Adding a name here changes what the Open Cap Table Coalition (OCF) would be asked
// to publish as part of the engine. A pull request that adds one must give the
// reason vestlang or the compiler can't do without it.
//
// The checker is a pure function over file paths and contents, so tests can run it
// on made-up files as well as on the real tree.

import { posix } from "node:path";
import ts from "typescript";

// --- the agreed names ------------------------------------------------------

const CORE = "@vestlang/core";
const MATH = "@vestlang/vesting-math";

export type EnginePackage = typeof CORE | typeof MATH;

const PACKAGE_DIRS: Readonly<Record<EnginePackage, string>> = {
  [CORE]: "packages/core",
  [MATH]: "packages/vesting-math",
};

const ENGINE_PACKAGES = [CORE, MATH] as const;

interface NamedExport {
  name: string;
  /** What is left at runtime: a value re-exported with `type` counts as a type. */
  kind: "value" | "type";
}

/** Any file in the repo may import it. */
interface VestlangExport extends NamedExport {
  package: EnginePackage;
  audience: "vestlang";
}

/** Exported from the math package only because the compiler needs it. */
interface CompilerExport extends NamedExport {
  package: typeof MATH;
  audience: "compiler";
  /**
   * Vestlang keeps its own copy of a few engine helpers instead of importing them.
   * Its test files, and only those, may import the engine's version to check that
   * the two agree. This never justifies an export: the compiler has to need the
   * name anyway.
   */
  agreementTests: boolean;
}

export type EngineExport = VestlangExport | CompilerExport;

const forVestlang = (
  pkg: EnginePackage,
  kind: NamedExport["kind"],
  names: readonly string[],
): VestlangExport[] =>
  names.map((name) => ({ package: pkg, name, kind, audience: "vestlang" }));

const forCompiler = (
  names: readonly string[],
  { agreementTests }: Pick<CompilerExport, "agreementTests">,
): CompilerExport[] =>
  names.map((name) => ({
    package: MATH,
    name,
    kind: "value",
    audience: "compiler",
    agreementTests,
  }));

export const ENGINE_EXPORTS: readonly EngineExport[] = [
  ...forVestlang(CORE, "value", [
    "CONTINGENT_START_SENTINEL",
    "compile",
    "compileWithProvenance",
    "isContingentStartSentinel",
    "statementAnchors",
    "templateAllocation",
    "validateTemplateAllocatable",
    "validateVestingRuntime",
    "validateVestingScheduleTemplate",
  ]),
  ...forVestlang(CORE, "type", [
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
  ]),
  ...forVestlang(MATH, "value", [
    "DEFAULT_VESTING_DAY_OF_MONTH",
    "MAX_INSTALLMENTS",
    "addPeriod",
    "allocateWithProvenance",
    "cumulativeRoundDown",
    "expandStatementGrid",
    "numericToFraction",
  ]),
  ...forVestlang(MATH, "type", [
    "AllocationContribution",
    "BigRational",
    "CliffInput",
    "Fraction",
    "GridParams",
    "ProvenancedAllocation",
    "RawEvent",
  ]),
  ...forCompiler(["installmentCapMessage", "sumShares"], {
    agreementTests: false,
  }),
  ...forCompiler(
    ["NUMERIC_PATTERN_SOURCE", "isValidCalendarDate", "tryNumericToFraction"],
    { agreementTests: true },
  ),
];

/**
 * The one place that may pass on a whole engine package: the published
 * `@vestlang/vestlang` package offers the compiler to its users as `core`. Only
 * this statement is excused; the rest of that file is checked like any other.
 */
const WHOLE_PACKAGE_REEXPORT = {
  path: "packages/vestlang/src/index.ts",
  specifier: CORE,
  exportedAs: "core",
} as const;

// --- what the checker takes and returns ------------------------------------

export interface SourceText {
  /** Relative to the repo root, with forward slashes. */
  path: string;
  content: string;
}

type Rule =
  /** An engine package has no `src/index.ts` among the files supplied. */
  | "index-missing"
  /** An engine index holds something other than `export { … } from "…"`. */
  | "index-not-named-re-export"
  | "index-exports-unlisted-name"
  | "index-lacks-listed-name"
  /** Listed as a value but exported as a type, or the reverse. */
  | "index-exports-wrong-kind"
  /** The index re-exports a name that its source file doesn't provide. */
  | "index-export-unresolved"
  | "imports-unlisted-name"
  /** The name is listed, but not for the file importing it. */
  | "imports-compiler-only-name"
  | "math-imports-compiler"
  | "engine-by-subpath"
  | "engine-by-relative-path"
  /** Anything but a named import or re-export, such as `import * as`. */
  | "engine-not-by-name"
  | "engine-reaches-outside-its-package";

export interface EngineViolation {
  path: string;
  rule: Rule;
  /** The exported or imported name, the module specifier, or the statement. */
  subject: string;
}

// --- reading a file's imports ----------------------------------------------

/** One way a file refers to another module. */
export type ModuleReference = { specifier: string } & (
  | { form: "named"; names: string[] }
  | { form: "namespace-re-export"; exportedAs: string }
  | { form: "other" }
);

// `a as b` refers to `a`: the name on the other module's side is the one that counts.
const originalNames = (
  elements: readonly (ts.ImportSpecifier | ts.ExportSpecifier)[],
): string[] => elements.map((e) => (e.propertyName ?? e.name).text);

const literalText = (node: ts.Node | undefined): string | undefined =>
  node && ts.isStringLiteralLike(node) ? node.text : undefined;

// An empty list (`import {} from "x"`) names nothing, so it is not a named import.
const namedOrOther = (specifier: string, names: string[]): ModuleReference =>
  names.length > 0
    ? { form: "named", specifier, names }
    : { form: "other", specifier };

function importReferences(node: ts.ImportDeclaration): ModuleReference[] {
  const specifier = literalText(node.moduleSpecifier);
  if (specifier === undefined) return [];
  const clause = node.importClause;
  const bindings = clause?.namedBindings;
  if (!bindings || !ts.isNamedImports(bindings)) {
    return [{ form: "other", specifier }];
  }
  const named = namedOrOther(specifier, originalNames(bindings.elements));
  // `import x, { y } from "…"` is a default import and a named one at once.
  return clause.name ? [{ form: "other", specifier }, named] : [named];
}

function exportReferences(node: ts.ExportDeclaration): ModuleReference[] {
  const specifier = literalText(node.moduleSpecifier);
  if (specifier === undefined) return [];
  const clause = node.exportClause;
  if (clause && ts.isNamedExports(clause)) {
    return [namedOrOther(specifier, originalNames(clause.elements))];
  }
  if (clause && !node.isTypeOnly) {
    const exportedAs = clause.name.text;
    return [{ form: "namespace-re-export", specifier, exportedAs }];
  }
  return [{ form: "other", specifier }];
}

// The forms that take in a module without naming what they use from it.
function unnamedSpecifier(node: ts.Node): string | undefined {
  // import x = require("…")
  if (ts.isExternalModuleReference(node)) return literalText(node.expression);
  // import("…").Name, as a type
  if (ts.isImportTypeNode(node)) {
    return ts.isLiteralTypeNode(node.argument)
      ? literalText(node.argument.literal)
      : undefined;
  }
  // import("…"), as a call
  if (
    ts.isCallExpression(node) &&
    node.expression.kind === ts.SyntaxKind.ImportKeyword
  ) {
    return literalText(node.arguments[0]);
  }
  // declare module "…" { }
  if (ts.isModuleDeclaration(node)) return literalText(node.name);
  return undefined;
}

const parse = ({ path, content }: SourceText): ts.SourceFile =>
  ts.createSourceFile(path, content, ts.ScriptTarget.ES2022);

/** Every module a file refers to, in the order written. */
export function moduleReferences(file: SourceText): ModuleReference[] {
  const references: ModuleReference[] = [];
  const visit = (node: ts.Node): void => {
    if (ts.isImportDeclaration(node)) {
      references.push(...importReferences(node));
    } else if (ts.isExportDeclaration(node)) {
      references.push(...exportReferences(node));
    } else {
      const specifier = unnamedSpecifier(node);
      if (specifier !== undefined)
        references.push({ form: "other", specifier });
      ts.forEachChild(node, visit);
    }
  };
  visit(parse(file));
  return references;
}

// --- checking imports ------------------------------------------------------

const isInside = (dir: string, path: string): boolean =>
  path === dir || path.startsWith(`${dir}/`);

/** The engine package a file belongs to, if any. */
export const enginePackageOf = (path: string): EnginePackage | undefined =>
  ENGINE_PACKAGES.find((pkg) => isInside(PACKAGE_DIRS[pkg], path));

const isTestFile = (path: string): boolean =>
  posix.dirname(path).split("/").includes("tests") ||
  /\.(?:test|spec)\./.test(posix.basename(path));

const mayImport = (path: string, listed: EngineExport): boolean =>
  listed.audience === "vestlang" ||
  enginePackageOf(path) !== undefined ||
  (listed.agreementTests && isTestFile(path));

function checkName(
  path: string,
  pkg: EnginePackage,
  name: string,
): EngineViolation[] {
  const listed = ENGINE_EXPORTS.find(
    (e) => e.package === pkg && e.name === name,
  );
  if (!listed) return [{ path, rule: "imports-unlisted-name", subject: name }];
  if (mayImport(path, listed)) return [];
  return [{ path, rule: "imports-compiler-only-name", subject: name }];
}

function checkRelative(path: string, specifier: string): EngineViolation[] {
  const target = posix.join(posix.dirname(path), specifier);
  const from = enginePackageOf(path);
  const to = enginePackageOf(target);
  if (to && to !== from) {
    return [{ path, rule: "engine-by-relative-path", subject: specifier }];
  }
  if (from && !to) {
    return [
      { path, rule: "engine-reaches-outside-its-package", subject: specifier },
    ];
  }
  return [];
}

const isListedReexport = (path: string, reference: ModuleReference): boolean =>
  reference.form === "namespace-re-export" &&
  path === WHOLE_PACKAGE_REEXPORT.path &&
  reference.specifier === WHOLE_PACKAGE_REEXPORT.specifier &&
  reference.exportedAs === WHOLE_PACKAGE_REEXPORT.exportedAs;

function checkReference(
  path: string,
  reference: ModuleReference,
): EngineViolation[] {
  const { specifier } = reference;
  if (/^\.\.?(?:\/|$)/.test(specifier)) return checkRelative(path, specifier);

  const pkg = ENGINE_PACKAGES.find((name) => isInside(name, specifier));
  if (!pkg) return [];
  // The math sits below the compiler, so it may not depend on it in any form.
  if (pkg === CORE && enginePackageOf(path) === MATH) {
    return [{ path, rule: "math-imports-compiler", subject: specifier }];
  }
  if (specifier !== pkg) {
    return [{ path, rule: "engine-by-subpath", subject: specifier }];
  }
  if (reference.form === "named") {
    return reference.names.flatMap((name) => checkName(path, pkg, name));
  }
  if (isListedReexport(path, reference)) return [];
  return [{ path, rule: "engine-not-by-name", subject: specifier }];
}

// --- checking the two indexes ----------------------------------------------

const indexPath = (pkg: EnginePackage): string =>
  `${PACKAGE_DIRS[pkg]}/src/index.ts`;

// Whether a name is a value or a type depends on what it points at, often in
// another file, so the indexes need the type checker and not just a parse. The
// program reads only the files supplied, which leaves out TypeScript's own library
// and npm packages; neither affects whether an engine export is a value or a type.
function createEngineProgram(files: readonly SourceText[]): ts.Program {
  const contents = new Map(files.map((f) => [`/${f.path}`, f.content]));
  const host: ts.CompilerHost = {
    fileExists: (path) => contents.has(path),
    readFile: (path) => contents.get(path),
    getSourceFile: (path, target) => {
      const content = contents.get(path);
      return content === undefined
        ? undefined
        : ts.createSourceFile(path, content, target);
    },
    writeFile: () => undefined,
    getDefaultLibFileName: () => "lib.d.ts",
    getCurrentDirectory: () => "/",
    getCanonicalFileName: (path) => path,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => "\n",
  };
  return ts.createProgram(
    ENGINE_PACKAGES.map((pkg) => `/${indexPath(pkg)}`),
    {
      noLib: true,
      types: [],
      target: ts.ScriptTarget.ES2022,
      module: ts.ModuleKind.ESNext,
      moduleResolution: ts.ModuleResolutionKind.Bundler,
      paths: Object.fromEntries(
        ENGINE_PACKAGES.map((pkg) => [pkg, [`/${indexPath(pkg)}`]]),
      ),
    },
    host,
  );
}

// A re-export is an alias, possibly of another alias. One `type` keyword anywhere
// along the way erases the name at runtime, whatever it finally points at.
function exportedKind(
  checker: ts.TypeChecker,
  exported: ts.Symbol,
): NamedExport["kind"] | undefined {
  const isAlias = (symbol: ts.Symbol): boolean =>
    (symbol.flags & ts.SymbolFlags.Alias) !== 0;

  const target = isAlias(exported)
    ? checker.getAliasedSymbol(exported)
    : exported;
  // Also what a chain of re-exports that leads back to itself ends in, so the walk
  // below always finishes.
  if (checker.isUnknownSymbol(target)) return undefined;

  let step: ts.Symbol | undefined = exported;
  while (step && isAlias(step)) {
    if (step.declarations?.some(ts.isTypeOnlyImportOrExportDeclaration)) {
      return "type";
    }
    step = checker.getImmediateAliasedSymbol(step);
  }
  return target.flags & ts.SymbolFlags.Value ? "value" : "type";
}

const isNamedReExport = (statement: ts.Statement): boolean =>
  ts.isExportDeclaration(statement) &&
  statement.moduleSpecifier !== undefined &&
  statement.exportClause !== undefined &&
  ts.isNamedExports(statement.exportClause);

function checkIndex(
  program: ts.Program,
  pkg: EnginePackage,
): EngineViolation[] {
  const path = indexPath(pkg);
  const index = program.getSourceFile(`/${path}`);
  if (!index) return [{ path, rule: "index-missing", subject: pkg }];

  const violations: EngineViolation[] = [];
  const report = (rule: Rule, subject: string): void => {
    violations.push({ path, rule, subject });
  };

  for (const statement of index.statements) {
    if (!isNamedReExport(statement)) {
      report("index-not-named-re-export", statement.getText(index));
    }
  }

  // Only names written in an export list are compared. Any other kind of export is
  // reported above as a whole statement.
  const exportedNames = index.statements.flatMap((statement) =>
    ts.isExportDeclaration(statement) &&
    statement.exportClause &&
    ts.isNamedExports(statement.exportClause)
      ? statement.exportClause.elements.map((element) => element.name.text)
      : [],
  );
  const checker = program.getTypeChecker();
  const module = checker.getSymbolAtLocation(index);
  const symbols = new Map(
    (module ? checker.getExportsOfModule(module) : []).map((s) => [s.name, s]),
  );
  const listed = ENGINE_EXPORTS.filter((e) => e.package === pkg);

  for (const name of exportedNames) {
    const entry = listed.find((e) => e.name === name);
    if (!entry) {
      report("index-exports-unlisted-name", name);
      continue;
    }
    const symbol = symbols.get(name);
    const kind = symbol && exportedKind(checker, symbol);
    if (!kind) report("index-export-unresolved", name);
    else if (kind !== entry.kind) report("index-exports-wrong-kind", name);
  }
  for (const { name } of listed) {
    if (!exportedNames.includes(name)) report("index-lacks-listed-name", name);
  }
  return violations;
}

// --- the checker -----------------------------------------------------------

/**
 * Every place the supplied files break the rules above. `files` must include the
 * engine packages' own source, since their indexes are checked too.
 */
export function findEngineSurfaceViolations(
  files: readonly SourceText[],
): EngineViolation[] {
  const program = createEngineProgram(files);
  return [
    ...ENGINE_PACKAGES.flatMap((pkg) => checkIndex(program, pkg)),
    ...files.flatMap((file) =>
      moduleReferences(file).flatMap((reference) =>
        checkReference(file.path, reference),
      ),
    ),
  ];
}
