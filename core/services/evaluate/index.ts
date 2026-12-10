// The evaluate service's face: the normalizer (LegalRuleML → RuleBase), the reference oracle
// (RuleBase + Scenario → Evaluation), the s(CASP) backend, the chat's scenario reading, and the
// contract types every backend shares.
export { normalize } from "./normalize"
export { evaluate, CAPABILITIES } from "./oracle"
export { evaluate as evaluateScasp, evaluateAsync as evaluateScaspAsync, available as scaspAvailable, compile as compileScasp, CAPABILITIES as SCASP_CAPABILITIES } from "./scasp"
export { atomText, readRequest, readScenario, renderCase, renderEvaluation, evaluationView, evaluationText, relationWords, relationVocabulary, termText } from "./chat"
export type { ActRef, EvaluationContext, EvaluationGroup, EvaluationSource, EvaluationVerdict, EvaluationView, EvaluationWhy, RelationUse, ScenarioReading, ScenarioRequest, WhyKind } from "./chat"
export type * from "./types"
