// The evaluate service's face: the normalizer (LegalRuleML → RuleBase), the reference oracle
// (RuleBase + Scenario → Evaluation), the s(CASP) backend, the chat's scenario reading, and the
// contract types every backend shares.
export { normalize } from "./normalize"
export { evaluate, CAPABILITIES } from "./oracle"
export { evaluate as evaluateScasp, available as scaspAvailable, compile as compileScasp, CAPABILITIES as SCASP_CAPABILITIES } from "./scasp"
export { readRequest, readScenario, renderCase, renderEvaluation, relationVocabulary } from "./chat"
export type { ActRef, RelationUse, ScenarioReading, ScenarioRequest } from "./chat"
export type * from "./types"
