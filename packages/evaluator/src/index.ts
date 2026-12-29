// The evaluator's public API — the orchestration entry points.
export {
  evaluateStatement,
  evaluateClauseGroups,
  evaluateProgram,
  evaluateProgramWithContributions,
  chainGroupIndices,
} from "./evaluate.js";
export type { StatementContribution } from "./resolve/types.js";
export {
  resolveVestingStart,
  type ResolvedAnchor,
} from "./interpret/resolveVestingStart.js";
export { evaluateProgramAsOf, type VestedResult } from "./asof.js";
export {
  coalesceAtGrantDate,
  foldSameDateInstallments,
  type CoalesceRow,
} from "./coalesce.js";
export { findingsFromTemplateAllocation } from "./allocation-findings.js";
export { MAX_EVENTS } from "./limits.js";

// Persistence / sidecar — consumed by @vestlang/pipeline (persist/rehydrate
// orchestration, behind the vestlang_persist / vestlang_rehydrate MCP tools)
// and by @vestlang/tools' artifact-schema module.
export {
  isRehydrateDefinitionError,
  RehydrateDefinitionError,
  isRehydrateMissingStartMarkerError,
  RehydrateMissingStartMarkerError,
  isRehydrateUnexpectedStartError,
  RehydrateUnexpectedStartError,
  isSyntheticNamespaceError,
  SyntheticNamespaceError,
  type RehydrateResult,
  VESTLANG_SIDECAR_NAMESPACE,
  fromSidecar,
  toPersisted,
  rehydratePersisted,
  type PersistedArtifact,
} from "./resolve/index.js";
