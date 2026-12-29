// Shared types, allowlists, and deterministic helpers for the Clean-Room Query Gate (ES§19).
import { sha256 } from './ai-digest.ts';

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

/** Union of the eight allowlisted clean-room query intents. */
export type CleanRoomIntent = (typeof CLEAN_ROOM_INTENTS)[number];

/** Number of milliseconds in one calendar day. */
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

/** Strict 4-slot outbound query shape. Never accepts raw LLM sentences. */
export interface CleanRoomQuerySlots {
  intent: CleanRoomIntent;
  authority: string;
  topic: string;
  yearOrVersion?: string;
}

/** Pipeline stage that produced a Clean-Room Gate notice. */
export type GateLayer =
  | 'trigger'
  | 'cache'
  | 'layer1_deterministic'
  | 'layer2_blind_auditor'
  | 'layer3_human'
  | 'budget_cap'
  | 'return_scrubber';

/** Outcome status returned by a Clean-Room Gate check. */
export type GateStatus = 'skipped' | 'cache_hit' | 'pass' | 'reframe' | 'needs_approval' | 'blocked';

/** Structured, plain-English notice explaining when and why the gate fired. */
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

/** Single verified public claim returned by Tier 2 with source URL and dates. */
export interface FactClaim {
  fact: string;
  sourceUrl: string;
  publishedDate: string;
  checkedDate: string;
}

/** Scrubbed and cached set of public claims for one clean-room query hash. */
export interface FactCard {
  queryHash: string;
  intent: CleanRoomIntent;
  authority: string;
  claims: readonly FactClaim[];
  cachedAtMs: number;
  expiresAtMs: number;
}

/** Unverified Tier 2 payload passed into the return-path scrubber. */
export interface RawFactCardInput {
  queryHash: string;
  intent: CleanRoomIntent;
  authority: string;
  claims: readonly FactClaim[];
}

/** Single audit log entry recorded for every gate decision in a review session. */
export interface CleanRoomAuditEntry {
  atMs: number;
  queryHash: string;
  intent: string;
  authority: string;
  status: GateStatus;
  layer: GateLayer;
  code: string;
}

/** Optional configuration overrides for authorities, blocked terms, caps, and TTLs. */
export interface CleanRoomConfig {
  allowedAuthorities?: readonly string[];
  extraAuthorities?: readonly string[];
  blockedTerms?: readonly string[];
  secrets?: readonly string[];
  maxQueriesPerReview?: number;
  autoApproveIntents?: readonly CleanRoomIntent[];
  ttlOverridesMs?: Partial<Record<CleanRoomIntent, number>>;
}

const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;

const INTENT_TEMPLATES: Readonly<Record<CleanRoomIntent, string>> = {
  official_rules: 'official rules',
  version_changelog: 'release notes changelog',
  security_advisory: 'security advisory cve',
  pricing_quota: 'official pricing limits quota',
  standard_spec: 'specification standard',
  license_terms: 'license terms of service',
  entity_registry: 'public registry filing',
  safety_recall: 'official recall safety alert',
};

/** Detects invisible Unicode format controls, bidi overrides, tag blocks, and variation-selector smuggling. */
export function hasHiddenUnicode(text: string): boolean {
  for (const ch of text) {
    const cp = ch.codePointAt(0) ?? 0;
    if (
      (cp >= 0x200b && cp <= 0x200f) ||
      (cp >= 0x202a && cp <= 0x202e) ||
      (cp >= 0x2060 && cp <= 0x206f) ||
      cp === 0xfeff ||
      (cp >= 0xe0000 && cp <= 0xe007f) ||
      (cp >= 0xe0100 && cp <= 0xe01ef)
    ) {
      return true;
    }
  }
  return false;
}

/** Normalises a domain host string in linear time (lowercase, stripped of trailing dots). */
export function normaliseAuthority(raw: string): string {
  const lower = raw.trim().toLowerCase();
  let end = lower.length;
  while (end > 0 && lower.charCodeAt(end - 1) === 46) end -= 1;
  return lower.slice(0, end);
}

/** True when `host` is an exact match or strict subdomain of any allowlisted domain. */
export function isAllowedAuthority(host: string, allowed: readonly string[]): boolean {
  const norm = normaliseAuthority(host);
  if (!HOST_RE.test(norm)) return false;
  return allowed.some((entry) => {
    const base = normaliseAuthority(entry);
    return norm === base || norm.endsWith(`.${base}`);
  });
}

/** Checks whether a review lens needs live web verification at all. */
export function shouldRunCleanRoomCheck(lens: string): GateNotice {
  const norm = lens.trim().toLowerCase();
  if (SKIP_WEB_LENSES.includes(norm)) {
    return {
      status: 'skipped',
      layer: 'trigger',
      code: 'LENS_NO_WEB_NEEDED',
      reason: `Skipped web lookup because the "${norm}" lens does not depend on live external facts.`,
    };
  }
  return {
    status: 'pass',
    layer: 'trigger',
    code: 'LENS_ELIGIBLE',
    reason: `The "${norm}" lens may verify time-sensitive external facts via the Clean-Room Gate.`,
  };
}

/** Canonical string and SHA-256 hash for a validated slot tuple (used as cache key). */
export function canonicalQueryKey(slots: CleanRoomQuerySlots): { canonical: string; queryHash: string } {
  const authority = normaliseAuthority(slots.authority);
  const topic = slots.topic.trim().toLowerCase().replace(/\s+/g, ' ');
  const yv = (slots.yearOrVersion ?? '').trim().toLowerCase();
  const canonical = `${slots.intent}|${authority}|${topic}|${yv}`;
  return { canonical, queryHash: sha256(canonical) };
}

/** Deterministically renders a neutral 1-line search string from validated slots. */
export function renderCleanRoomQuery(slots: CleanRoomQuerySlots): string {
  const authority = normaliseAuthority(slots.authority);
  const topic = slots.topic.trim().toLowerCase().replace(/\s+/g, ' ');
  const yv = (slots.yearOrVersion ?? '').trim();
  const prefix = INTENT_TEMPLATES[slots.intent];
  return [`site:${authority}`, prefix, topic, yv].filter(Boolean).join(' ');
}

/** Formats any GateNotice into a concise plain-English chat message showing exact root cause. */
export function formatGateNotice(notice: GateNotice): string {
  const statusLabel = notice.status.toUpperCase().replace('_', ' ');
  const lines = [
    `Clean-Room Gate: ${statusLabel} (${notice.layer} · ${notice.code})`,
    `- Root cause: ${notice.reason}`,
  ];
  if (notice.renderedQuery) lines.push(`- Query: \`${notice.renderedQuery}\``);
  if (notice.fixHint) lines.push(`- How to fix: ${notice.fixHint}`);
  return lines.join('\n');
}
