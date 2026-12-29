// The newest names the core's entry exports: the lenses (editor spec §33) and Wave 10's. Kept apart from index.ts.
export {
  acceptLens,
  lensLibrary,
  lensText,
  proposeLens,
  readyLenses,
  writeLens,
  type LensDraft,
  type LensOrigin,
  type LensProposal,
  type LibraryLens,
} from './lens-library.ts';
export {
  DORMANT_DAYS,
  RECENT_COUNT,
  findLenses,
  lensFreshness,
  recentLenses,
  type LensFreshness,
  type LensRun,
} from './lens-freshness.ts';
// view presets by need (§69)
export {
  STARTERS,
  PRESET_SETTINGS,
  starterOf,
  holdsStill,
  READING_CLASS,
  presetClasses,
  keepsTrail,
  readsPlain,
  markBody,
  shortLabel,
  labelsFor,
  presetChange,
  floored,
  deviceWins,
  presetFor,
  presetFile,
  presetFrom,
  OWN_PRESET,
  adoptOwn,
  presetToShare,
  type ViewChain,
  type ViewPreset,
  type DeviceAsks,
} from './view-presets.ts';
export { presetPreview, presetUndo, type PresetLine } from './view-preset-preview.ts';
export { PRESET_IDS, type PresetChoice } from './style-graph.ts'; // a graph's own preset (§69)
// a view as its six layers, and the Render line that sets its space and painter (§68, layout_concept_layers)
export {
  PAINTERS,
  SPACES,
  paintersFrom,
  renderFor,
  spaceMode,
  type Painter,
  type Render,
  type Space,
} from './render-choice.ts';
export { VIEW_LAYERS, viewLayers, type ViewLayer, type ViewLayers } from './view-layers.ts';
// bends round a focus, flat and in space (§68, projections_all_on; ES§77, bends_named_lens_saved)
export {
  FISHEYE_PX,
  BEND_KINDS,
  bent,
  bentPoints,
  bentSpace,
  bendRound,
  fisheye,
  spaceSeen,
  unbent,
  type Bend,
  type Radial,
} from './bends.ts';
// what the work/personal boundary builds on (§40, packages/boundary): a setting's rules, a block written back, grants
export { applyBoundary, type Bounded, type CorporateSetting, type Redaction } from './export-boundary.ts';
export { gqlBlock } from './export-data-gql.ts';
export type { DataInfo, DataLink, DataThing, ExportedData } from './export-data-model.ts';
export { Permissions, readable, type Guarded } from './permissions.ts';
export * from './index-pictures.ts';
export { savedExploreFor, type ExploreSave, type SavedExplore } from './explore-saved.ts';
export * from './index-queries.ts';
// editing a thing where it is drawn, for the Copilot Cowork skill (§46, cowork_same_bytes)
export {
  addedNear,
  deleted,
  linkedTo,
  propertySet,
  quickLine,
  renamed,
  type BlockEdit,
  type LineWritten,
  type ThingAdded as ThingAddedNear,
} from './thing-edits.ts';
// graphs kept in a GitHub repository (§48)
export * from './index-repo.ts';
export * from './index-storage.ts';
export * from './index-vault-lenses.ts';
export {
  CLEAN_ROOM_INTENTS,
  DEFAULT_ALLOWED_AUTHORITIES,
  INTENT_TTL_MS,
  SKIP_WEB_LENSES,
  canonicalQueryKey,
  hasHiddenUnicode,
  isAllowedAuthority,
  normaliseAuthority,
  parseBlindAuditorVerdict,
  renderCleanRoomQuery,
  shouldRunCleanRoomCheck,
  validateCleanRoomQuery,
} from './clean-room-query.ts';
export type {
  CleanRoomAuditEntry,
  CleanRoomConfig,
  CleanRoomIntent,
  CleanRoomQuerySlots,
  FactCard,
  FactClaim,
  GateLayer,
  GateNotice,
  GateStatus,
  RawFactCardInput,
} from './clean-room-query.ts';
export { formatFactCardForLocalModel, formatGateNotice, scrubFactCard } from './clean-room-return.ts';
export { CleanRoomFactCache, CleanRoomReviewSession } from './clean-room-session.ts';
