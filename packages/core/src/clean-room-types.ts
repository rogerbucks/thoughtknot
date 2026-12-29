// Shared types and allowlist constants for the Clean-Room Query Gate.
// Host-free definitions used by outbound validation, return scrubbing, and caching.

/** Allowlisted clean-room query intents. Free-form intent verbs are never accepted. */
export const CLEAN_ROOM_INTENTS = [
  'official_rules',
  'version_changelog',
  'security_advisory',
  'pricing_quota',
  'standard_spec',
  'license_terms',
  'entity_registry',
  'safety_recall',
] as const;

/** One of the eight allowlisted clean-room query intents. */
export type CleanRoomIntent = (typeof CLEAN_ROOM_INTENTS)[number];

/** One day in milliseconds, shared with cache TTL calculations. */
export const DAY_MS = 24 * 60 * 60 * 1000;

/** Default local Fact Cache TTL per intent, in milliseconds. */
export const INTENT_TTL_MS: Readonly<Record<CleanRoomIntent, number>> = {
  official_rules: 30 * DAY_MS,
  version_changelog: 7 * DAY_MS,
  security_advisory: 1 * DAY_MS,
  pricing_quota: 14 * DAY_MS,
  standard_spec: 90 * DAY_MS,
  license_terms: 30 * DAY_MS,
  entity_registry: 30 * DAY_MS,
  safety_recall: 7 * DAY_MS,
};

/** Default primary-source domains allowed as query authorities. */
export const DEFAULT_ALLOWED_AUTHORITIES: readonly string[] = [
  'ato.gov.au',
  'asic.gov.au',
  'oaic.gov.au',
  'accc.gov.au',
  'tga.gov.au',
  'abr.business.gov.au',
  'legislation.gov.au',
  'gov.uk',
  'sec.gov',
  'fda.gov',
  'nvd.nist.gov',
  'cve.org',
  'rfc-editor.org',
  'w3.org',
  'owasp.org',
  'spdx.org',
  'npmjs.com',
  'pypi.org',
  'github.com',
  'nodejs.org',
  'python.org',
  'typescriptlang.org',
  'developer.mozilla.org',
];

/** Review lenses that never require live external web lookups. */
export const SKIP_WEB_LENSES: readonly string[] = ['prose', 'voice', 'style', 'pure_logic'];

/** Strict four-slot outbound query shape. Raw LLM sentences are never accepted. */
export interface CleanRoomQuerySlots {
  intent: CleanRoomIntent;
  authority: string;
  topic: string;
  yearOrVersion?: string;
}

/** Pipeline layer that produced a Clean-Room Gate notice. */
export type GateLayer =
  | 'trigger'
  | 'cache'
  | 'layer1_deterministic'
  | 'layer2_blind_auditor'
  | 'layer3_human'
  | 'budget_cap'
  | 'return_scrubber';

/** Outcome status returned by a Clean-Room Gate step. */
export type GateStatus = 'skipped' | 'cache_hit' | 'pass' | 'reframe' | 'needs_approval' | 'blocked';

/** Structured plain-English notice explaining when and why the gate fired. */
export interface GateNotice {
  status: GateStatus;
  layer: GateLayer;
  code: string;
  reason: string;
  fixHint?: string;
  renderedQuery?: string;
  queryHash?: string;
  suggestedTopic?: string;
}

/** One verified factual claim returned from Tier 2 with primary URL and dates. */
export interface FactClaim {
  fact: string;
  sourceUrl: string;
  publishedDate: string;
  checkedDate: string;
}

/** Scrubbed Fact Card stored in the local TTL cache. */
export interface FactCard {
  queryHash: string;
  intent: CleanRoomIntent;
  authority: string;
  claims: readonly FactClaim[];
  cachedAtMs: number;
  expiresAtMs: number;
}

/** Unscrubbed Fact Card payload arriving from Tier 2. */
export interface RawFactCardInput {
  queryHash: string;
  intent: CleanRoomIntent;
  authority: string;
  claims: readonly FactClaim[];
}

/** Append-only audit log entry. Stores hashes and codes, never Tier 1 text. */
export interface CleanRoomAuditEntry {
  atMs: number;
  queryHash: string;
  intent: string;
  authority: string;
  status: GateStatus;
  layer: GateLayer;
  code: string;
}

/** Optional configuration overriding allowlists, blocked terms, cap, and TTLs. */
export interface CleanRoomConfig {
  allowedAuthorities?: readonly string[];
  extraAuthorities?: readonly string[];
  blockedTerms?: readonly string[];
  secrets?: readonly string[];
  maxQueriesPerReview?: number;
  autoApproveIntents?: readonly CleanRoomIntent[];
  ttlOverridesMs?: Partial<Record<CleanRoomIntent, number>>;
}
