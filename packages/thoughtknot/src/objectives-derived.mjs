// Re-exports shared zero-dependency Horizon Objectives logic for Node & MCP derived rollups (#4000).
export {
  OBJ_COMPUTED_KEYS,
  OBJ_MET_STATUSES,
  buildObjectivePromotion,
  buildPrerequisiteLookup,
  computeObjectivesRollup,
  derivePromotedOutcomeId,
  evaluateObjectiveReadiness,
  normalizeObjectiveDeps,
  stripObjectiveDisplayFields,
  toggleObjectiveDependency,
} from '../web/objectives-logic.js';
