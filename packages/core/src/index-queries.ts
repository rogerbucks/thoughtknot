// The names the core's entry exports for filters and queries saved by name (editor spec ES§25 and ES§75). Kept apart from
// index-late.ts so each file stays short.
export { namedFilterRemoved, namedFiltersOf, type NamedFilterSave, type NamedFilters } from './filter-named.ts';
// queries saved by name, opened, asked again and kept on the device (ES§75)
export { type SavedQueries, type SavedQuery, type SavedQuerySave } from './filter-manage.ts';
export { savedQueryRemove, savedQueryRenamed, savedQueryWritten } from './filter-manage-note.ts';
export { queryCache, type DeviceStore } from './filter-cache.ts';
export { queryFitless } from './filter-fuzzy.ts';
export { CLEAN_ROOM_INTENTS, DEFAULT_ALLOWED_AUTHORITIES, INTENT_TTL_MS, SKIP_WEB_LENSES } from './clean-room-types.ts';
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
} from './clean-room-types.ts';
export {
  canonicalQueryKey,
  hasHiddenUnicode,
  isAllowedAuthority,
  normaliseAuthority,
  parseBlindAuditorVerdict,
  renderCleanRoomQuery,
  shouldRunCleanRoomCheck,
  validateCleanRoomQuery,
} from './clean-room-query.ts';
export { formatFactCardForLocalModel, formatGateNotice, scrubFactCard } from './clean-room-return.ts';
export { CleanRoomFactCache, CleanRoomReviewSession } from './clean-room-session.ts';
