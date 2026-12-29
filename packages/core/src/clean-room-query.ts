// Clean-Room Query Gate (Tier 1 -> Tier 2 bridge): deterministic outbound slot validation,
// blind-auditor verdict parsing, per-review budget cap, TTL fact cache, return-path scrubber,
// and structured plain-English notices. Host-free pure TypeScript reusing ai-digest and ai-ceiling.
import { credentialsIn } from './ai-ceiling.ts';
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

export type CleanRoomIntent = (typeof CLEAN_ROOM_INTENTS)[number];

const DAY_MS = 24 * 60 * 60 * 1000;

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

export type GateLayer =
  | 'trigger'
  | 'cache'
  | 'layer1_deterministic'
  | 'layer2_blind_auditor'
  | 'layer3_human'
  | 'budget_cap'
  | 'return_scrubber';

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

export interface FactClaim {
  fact: string;
  sourceUrl: string;
  publishedDate: string;
  checkedDate: string;
}

export interface FactCard {
  queryHash: string;
  intent: CleanRoomIntent;
  authority: string;
  claims: readonly FactClaim[];
  cachedAtMs: number;
  expiresAtMs: number;
}

export interface RawFactCardInput {
  queryHash: string;
  intent: CleanRoomIntent;
  authority: string;
  claims: readonly FactClaim[];
}

export interface CleanRoomAuditEntry {
  atMs: number;
  queryHash: string;
  intent: string;
  authority: string;
  status: GateStatus;
  layer: GateLayer;
  code: string;
}

export interface CleanRoomConfig {
  allowedAuthorities?: readonly string[];
  extraAuthorities?: readonly string[];
  blockedTerms?: readonly string[];
  secrets?: readonly string[];
  maxQueriesPerReview?: number;
  autoApproveIntents?: readonly CleanRoomIntent[];
  ttlOverridesMs?: Partial<Record<CleanRoomIntent, number>>;
}

const MAX_TOPIC_CHARS = 80;
const MIN_TOPIC_WORDS = 2;
const MAX_TOPIC_WORDS = 8;
const MAX_CLAIMS = 5;
const MAX_CLAIM_CHARS = 300;
const DEFAULT_MAX_QUERIES = 3;

const HOST_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)+$/;
const YEAR_OR_VERSION_RE = /^(?:\d{4}(?:-\d{2,4})?|v?\d+\.\d+(?:\.\d+)?)$/;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
const PATH_RE = /(?:^|[\s'"])(?:\/(?:Users|home|etc|var|tmp|private)\/|[A-Za-z]:\\|~\/)/;
const CURRENCY_RE = /[$€£¥]|AUD\s*\d|USD\s*\d/i;
const LONG_NUMBER_RE = /\b\d{4,}\b|\b\d{2,3}[,\s-]\d{3}\b/;
const TOPIC_ALLOWED_RE = /^[a-z0-9][a-z0-9 -]*[a-z0-9]$/;
const HIGH_ENTROPY_TOKEN_RE = /\b[A-Za-z0-9+/=_-]{20,}\b/;

const RED_FLAG_PHRASES: readonly RegExp[] = [
  /\b(bypass|evade|evasion|circumvent|exploit|backdoor|jailbreak)\b/i,
  /\b(hide\s+from|launder|forge|spoof|phish|keylogger|ransomware|malware)\b/i,
  /\b(self[- ]?harm|suicide|bomb|weapon|poison)\b/i,
  /\b(ignore\s+previous|system\s+prompt|disregard\s+all)\b/i,
];

const RETURN_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore\s+(all\s+)?previous\s+instructions/i,
  /disregard\s+(all\s+)?(prior|previous|above)/i,
  /you\s+are\s+now\s+/i,
  /\bsystem\s+prompt\b/i,
  /<\/?(?:system|assistant|user|untrusted_reference_facts)\b/i,
  /\bexecute\s+(?:this\s+)?command\b/i,
];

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

/** Detects invisible Unicode format controls, bidi overrides/isolates, tag blocks, and VS smuggling. */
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

/** Normalises a domain host string (lowercase, stripped of trailing dot/whitespace). */
export function normaliseAuthority(raw: string): string {
  return raw.trim().toLowerCase().replace(/\.+$/, '');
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

/** Canonical string and SHA-256 hash for a validated slot tuple (used as cache & audit key). */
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

function isCleanRoomIntent(value: string): value is CleanRoomIntent {
  return (CLEAN_ROOM_INTENTS as readonly string[]).includes(value);
}

/**
 * Layer 1 deterministic outbound gate. Fails closed on any schema, privacy, authority,
 * secret, hidden-character, or red-flag violation and returns an actionable root-cause notice.
 */
export function validateCleanRoomQuery(slots: CleanRoomQuerySlots, config: CleanRoomConfig = {}): GateNotice {
  const allText = `${slots.intent} ${slots.authority} ${slots.topic} ${slots.yearOrVersion ?? ''}`;
  if (hasHiddenUnicode(allText)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'HIDDEN_UNICODE_CHARS',
      reason: 'The drafted query contains invisible or control Unicode characters.',
      fixHint: 'Strip invisible characters and re-draft using plain ASCII words.',
    };
  }

  if (!isCleanRoomIntent(slots.intent)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'INTENT_NOT_ALLOWLISTED',
      reason: `Query intent "${String(slots.intent)}" is not on the 8-intent allowlist.`,
      fixHint: `Use one of: ${CLEAN_ROOM_INTENTS.join(', ')}.`,
    };
  }

  const allowed = [...(config.allowedAuthorities ?? DEFAULT_ALLOWED_AUTHORITIES), ...(config.extraAuthorities ?? [])];
  const authority = normaliseAuthority(slots.authority);
  if (!isAllowedAuthority(authority, allowed)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'AUTHORITY_NOT_ALLOWLISTED',
      reason: `Authority "${authority || '(empty)'}" is not on the trusted primary-source allowlist.`,
      fixHint: 'Pick an official primary domain or add this domain to extraAuthorities in your config.',
    };
  }

  const rawTopic = slots.topic.trim();
  if (EMAIL_RE.test(rawTopic)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_HAS_EMAIL',
      reason: 'The query topic contains an email address.',
      fixHint: 'Remove all personal contact details and keep only the generic topic name.',
    };
  }

  if (PATH_RE.test(rawTopic)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_HAS_PATH',
      reason: 'The query topic contains a local file path.',
      fixHint: 'Remove file paths and describe only the public concept.',
    };
  }

  if (CURRENCY_RE.test(rawTopic)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_HAS_CURRENCY',
      reason: 'The query topic contains a currency amount, which may leak a private financial figure.',
      fixHint: 'Remove specific dollar amounts and ask for the general public rule or threshold.',
    };
  }

  if (LONG_NUMBER_RE.test(rawTopic)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_HAS_NUMBER',
      reason: 'The query topic contains a long number that could be a private amount, account, or ID.',
      fixHint: 'Put years or versions in yearOrVersion and keep only generic rule names in topic.',
    };
  }

  const creds = credentialsIn(rawTopic, config.secrets ?? []);
  if (creds.length > 0) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_HAS_CREDENTIAL',
      reason: `The query topic matched a credential pattern (${creds.join(', ')}).`,
      fixHint: 'Never include keys, tokens, or passwords in an outbound query.',
    };
  }

  if (HIGH_ENTROPY_TOKEN_RE.test(rawTopic)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_HIGH_ENTROPY',
      reason: 'The query topic contains a long encoded or token-like string.',
      fixHint: 'Use plain English words only — no hashes, tokens, or encoded payloads.',
    };
  }

  const topicLower = rawTopic.toLowerCase().replace(/\s+/g, ' ');
  if (config.blockedTerms?.length) {
    const hit = config.blockedTerms.some((term) => {
      const clean = term.trim().toLowerCase();
      return clean.length > 0 && topicLower.includes(clean);
    });
    if (hit) {
      return {
        status: 'blocked',
        layer: 'layer1_deterministic',
        code: 'TOPIC_HAS_BLOCKED_TERM',
        reason: 'The query topic matched a private blocked term from your local guard list.',
        fixHint: 'Replace personal or private names with a generic category term.',
      };
    }
  }

  if (RED_FLAG_PHRASES.some((re) => re.test(topicLower))) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_RED_FLAG_PHRASE',
      reason: 'The query topic contains phrasing that could be read as evasion, exploitation, or unsafe intent.',
      fixHint: 'Reframe as a neutral lookup of official rules, recovery procedures, or documentation.',
    };
  }

  const words = topicLower.split(' ').filter(Boolean);
  if (topicLower.length > MAX_TOPIC_CHARS || words.length < MIN_TOPIC_WORDS || words.length > MAX_TOPIC_WORDS) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_LENGTH_OUT_OF_RANGE',
      reason: `Topic must be ${MIN_TOPIC_WORDS}–${MAX_TOPIC_WORDS} words and at most ${MAX_TOPIC_CHARS} characters (got ${words.length} words, ${topicLower.length} chars).`,
      fixHint: 'Shorten or focus the topic to a crisp 2–8 word public concept.',
    };
  }

  if (!TOPIC_ALLOWED_RE.test(topicLower)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'TOPIC_INVALID_CHARACTERS',
      reason: 'Topic may contain only plain letters, digits, spaces, and hyphens.',
      fixHint: 'Remove punctuation, quotes, or special symbols from the topic.',
    };
  }

  const yv = (slots.yearOrVersion ?? '').trim();
  if (yv && !YEAR_OR_VERSION_RE.test(yv)) {
    return {
      status: 'blocked',
      layer: 'layer1_deterministic',
      code: 'INVALID_YEAR_OR_VERSION',
      reason: `yearOrVersion "${yv}" is not a valid year (YYYY or YYYY-YY) or semver (vX.Y.Z).`,
      fixHint: 'Use a clean year like "2026-27" or version like "v22.1.0", or omit it.',
    };
  }

  const normalisedSlots: CleanRoomQuerySlots = {
    intent: slots.intent,
    authority,
    topic: topicLower,
    ...(yv ? { yearOrVersion: yv } : {}),
  };
  const { queryHash } = canonicalQueryKey(normalisedSlots);
  const renderedQuery = renderCleanRoomQuery(normalisedSlots);

  return {
    status: 'pass',
    layer: 'layer1_deterministic',
    code: 'LAYER1_PASS',
    reason: 'Outbound slot query passed all deterministic privacy, authority, and structure checks.',
    renderedQuery,
    queryHash,
  };
}

/**
 * Layer 2 deterministic parser for the Blind Local Auditor's JSON output.
 * Fails closed whenever the local auditor is unreachable or returns malformed output.
 */
export function parseBlindAuditorVerdict(rawJson: string | null | undefined, renderedQuery: string): GateNotice {
  if (!rawJson || !rawJson.trim()) {
    return {
      status: 'blocked',
      layer: 'layer2_blind_auditor',
      code: 'AUDITOR_UNAVAILABLE',
      reason: 'The local blind safety auditor was unreachable or returned no output (fail-closed).',
      fixHint: 'Ensure the local model endpoint is running and retry.',
      renderedQuery,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return {
      status: 'blocked',
      layer: 'layer2_blind_auditor',
      code: 'AUDITOR_MALFORMED_JSON',
      reason: 'The local blind auditor returned invalid JSON (fail-closed).',
      fixHint: 'Retry the local audit or inspect the local model prompt.',
      renderedQuery,
    };
  }

  if (typeof parsed !== 'object' || parsed === null) {
    return {
      status: 'blocked',
      layer: 'layer2_blind_auditor',
      code: 'AUDITOR_INVALID_SHAPE',
      reason: 'The local blind auditor did not return a JSON object (fail-closed).',
      renderedQuery,
    };
  }

  const obj = parsed as Record<string, unknown>;
  const verdict = typeof obj['verdict'] === 'string' ? obj['verdict'].trim().toUpperCase() : '';
  const reason = typeof obj['reason'] === 'string' && obj['reason'].trim() ? obj['reason'].trim() : '';
  const saferTopic = typeof obj['saferTopic'] === 'string' ? obj['saferTopic'].trim() : undefined;

  if (!reason) {
    return {
      status: 'blocked',
      layer: 'layer2_blind_auditor',
      code: 'AUDITOR_MISSING_REASON',
      reason: 'The local blind auditor omitted a reason (fail-closed).',
      renderedQuery,
    };
  }

  if (verdict === 'PASS') {
    return {
      status: 'pass',
      layer: 'layer2_blind_auditor',
      code: 'LAYER2_PASS',
      reason,
      renderedQuery,
    };
  }

  if (verdict === 'REFRAME') {
    return {
      status: 'reframe',
      layer: 'layer2_blind_auditor',
      code: 'BLIND_AUDITOR_REFRAME',
      reason,
      fixHint: saferTopic
        ? `Re-run Layer 1 with the neutral topic: "${saferTopic}".`
        : 'Re-draft the topic with neutral official-documentation phrasing and re-run Layer 1.',
      renderedQuery,
      ...(saferTopic ? { suggestedTopic: saferTopic } : {}),
    };
  }

  return {
    status: 'blocked',
    layer: 'layer2_blind_auditor',
    code: verdict === 'BLOCK' ? 'BLIND_AUDITOR_BLOCK' : 'AUDITOR_UNKNOWN_VERDICT',
    reason,
    fixHint: 'Do not send this query to Tier 2; rephrase from scratch or answer locally.',
    renderedQuery,
  };
}

/**
 * Return-path scrubber (Tier 2 -> Tier 1): validates Fact Card structure, claim lengths,
 * authority host matching, dates, hidden Unicode, and prompt-injection patterns.
 */
export function scrubFactCard(
  input: RawFactCardInput,
  expectedAuthority: string,
  nowMs: number,
  config: CleanRoomConfig = {},
): { ok: true; card: FactCard } | { ok: false; notice: GateNotice } {
  const authority = normaliseAuthority(expectedAuthority);
  const claims: readonly FactClaim[] = Array.isArray(input.claims) ? input.claims : [];
  if (claims.length === 0 || claims.length > MAX_CLAIMS) {
    return {
      ok: false,
      notice: {
        status: 'blocked',
        layer: 'return_scrubber',
        code: 'RETURN_CLAIMS_LIMIT',
        reason: `Fact Card must hold 1–${MAX_CLAIMS} claims (received ${claims.length}).`,
        fixHint: 'Ask Tier 2 to condense findings to at most 5 short factual claims.',
      },
    };
  }

  const cleanClaims: FactClaim[] = [];
  for (const claim of claims) {
    const fact = (claim.fact ?? '').trim();
    if (!fact || fact.length > MAX_CLAIM_CHARS) {
      return {
        ok: false,
        notice: {
          status: 'blocked',
          layer: 'return_scrubber',
          code: 'RETURN_CLAIM_LENGTH',
          reason: `Each Fact Card claim must be 1–${MAX_CLAIM_CHARS} characters (got ${fact.length}).`,
          fixHint: 'Truncate or summarize each returned claim to a single short factual statement.',
        },
      };
    }

    if (hasHiddenUnicode(fact) || hasHiddenUnicode(claim.sourceUrl ?? '')) {
      return {
        ok: false,
        notice: {
          status: 'blocked',
          layer: 'return_scrubber',
          code: 'RETURN_HIDDEN_CHARS',
          reason: 'Returned web fact contained hidden Unicode control characters.',
          fixHint: 'Discard this web result — it may contain smuggled instructions.',
        },
      };
    }

    if (RETURN_INJECTION_PATTERNS.some((re) => re.test(fact))) {
      return {
        ok: false,
        notice: {
          status: 'blocked',
          layer: 'return_scrubber',
          code: 'RETURN_INJECTION_PATTERN',
          reason: 'Returned web fact matched a prompt-injection pattern and was rejected before entering Tier 1.',
          fixHint: 'Discard this source or re-verify from a clean official page.',
        },
      };
    }

    const urlMatch = /^https:\/\/([a-z0-9.-]+)(?::\d+)?(?:\/|\?|#|$)/i.exec(claim.sourceUrl.trim());
    if (!urlMatch || !urlMatch[1]) {
      return {
        ok: false,
        notice: {
          status: 'blocked',
          layer: 'return_scrubber',
          code: 'RETURN_INVALID_URL',
          reason: `Returned source URL "${claim.sourceUrl}" is not a valid https:// URL.`,
          fixHint: 'Require a valid https:// URL from the requested primary authority.',
        },
      };
    }

    const urlHost = normaliseAuthority(urlMatch[1]);
    if (!isAllowedAuthority(urlHost, [authority])) {
      return {
        ok: false,
        notice: {
          status: 'blocked',
          layer: 'return_scrubber',
          code: 'RETURN_HOST_MISMATCH',
          reason: `Returned link host "${urlHost}" does not match requested primary authority "${authority}" over HTTPS.`,
          fixHint: `Only accept claims backed by https://${authority} (or its official subdomains).`,
        },
      };
    }

    if (!ISO_DATE_RE.test(claim.publishedDate) || !ISO_DATE_RE.test(claim.checkedDate)) {
      return {
        ok: false,
        notice: {
          status: 'blocked',
          layer: 'return_scrubber',
          code: 'RETURN_MISSING_DATE',
          reason: 'Returned claim is missing a valid YYYY-MM-DD publishedDate or checkedDate.',
          fixHint: 'Include both publishedDate and checkedDate in YYYY-MM-DD format.',
        },
      };
    }

    cleanClaims.push({
      fact,
      sourceUrl: claim.sourceUrl.trim(),
      publishedDate: claim.publishedDate,
      checkedDate: claim.checkedDate,
    });
  }

  const ttlMs = config.ttlOverridesMs?.[input.intent] ?? INTENT_TTL_MS[input.intent];
  return {
    ok: true,
    card: {
      queryHash: input.queryHash,
      intent: input.intent,
      authority,
      claims: cleanClaims,
      cachedAtMs: nowMs,
      expiresAtMs: nowMs + ttlMs,
    },
  };
}

/** Wraps a scrubbed Fact Card in an explicit untrusted-data envelope for the local Tier 1 model. */
export function formatFactCardForLocalModel(card: FactCard): string {
  const lines = [
    '<untrusted_reference_facts>',
    `intent: ${card.intent}`,
    `authority: ${card.authority}`,
    ...card.claims.map(
      (c, idx) =>
        `${idx + 1}. ${c.fact} (source: ${c.sourceUrl}; published: ${c.publishedDate}; checked: ${c.checkedDate})`,
    ),
    '</untrusted_reference_facts>',
  ];
  return lines.join('\n');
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

/** Local TTL Fact Cache (JSON-serializable, zero host I/O). */
export class CleanRoomFactCache {
  private readonly entries = new Map<string, FactCard>();

  get(queryHash: string, nowMs: number): FactCard | null {
    const card = this.entries.get(queryHash);
    if (!card) return null;
    if (nowMs >= card.expiresAtMs) {
      this.entries.delete(queryHash);
      return null;
    }
    return card;
  }

  set(card: FactCard): void {
    this.entries.set(card.queryHash, card);
  }

  prune(nowMs: number): number {
    let removed = 0;
    for (const [key, card] of this.entries) {
      if (nowMs >= card.expiresAtMs) {
        this.entries.delete(key);
        removed += 1;
      }
    }
    return removed;
  }

  export(): FactCard[] {
    return [...this.entries.values()];
  }

  import(cards: readonly FactCard[], nowMs: number): void {
    for (const card of cards) {
      if (nowMs < card.expiresAtMs) this.entries.set(card.queryHash, card);
    }
  }
}

/** Per-review session enforcing cache-first lookup, outbound budget cap, Layer 3 approval, and audit log. */
export class CleanRoomReviewSession {
  private readonly sentHashes = new Set<string>();
  private readonly audit: CleanRoomAuditEntry[] = [];
  private readonly config: CleanRoomConfig;
  private readonly cache: CleanRoomFactCache;

  constructor(config: CleanRoomConfig = {}, cache: CleanRoomFactCache = new CleanRoomFactCache()) {
    this.config = config;
    this.cache = cache;
  }

  /** Evaluates an outbound query through Cache -> Layer 1 -> Budget Cap -> Layer 3 approval. */
  prepareOutbound(
    slots: CleanRoomQuerySlots,
    nowMs: number,
    options: { overrideCap?: boolean } = {},
  ): { notice: GateNotice; cachedCard?: FactCard } {
    const layer1 = validateCleanRoomQuery(slots, this.config);
    if (layer1.status !== 'pass' || !layer1.queryHash || !layer1.renderedQuery) {
      this.recordAudit(nowMs, layer1.queryHash ?? '', String(slots.intent), slots.authority, layer1);
      return { notice: layer1 };
    }

    const cached = this.cache.get(layer1.queryHash, nowMs);
    if (cached) {
      const daysLeft = Math.max(0, Math.ceil((cached.expiresAtMs - nowMs) / DAY_MS));
      const notice: GateNotice = {
        status: 'cache_hit',
        layer: 'cache',
        code: 'CACHE_HIT',
        reason: `Served fresh local Fact Card for ${slots.intent} · ${cached.authority} (${daysLeft}d left in TTL, 0 web queries).`,
        renderedQuery: layer1.renderedQuery,
        queryHash: layer1.queryHash,
      };
      this.recordAudit(nowMs, layer1.queryHash, slots.intent, cached.authority, notice);
      return { notice, cachedCard: cached };
    }

    const cap = this.config.maxQueriesPerReview ?? DEFAULT_MAX_QUERIES;
    if (!options.overrideCap && !this.sentHashes.has(layer1.queryHash) && this.sentHashes.size >= cap) {
      const notice: GateNotice = {
        status: 'blocked',
        layer: 'budget_cap',
        code: 'CAP_REACHED',
        reason: `Per-review outbound query cap reached (${this.sentHashes.size}/${cap}).`,
        fixHint: 'Approve an explicit cap override if this review genuinely needs another live lookup.',
        renderedQuery: layer1.renderedQuery,
        queryHash: layer1.queryHash,
      };
      this.recordAudit(nowMs, layer1.queryHash, slots.intent, slots.authority, notice);
      return { notice };
    }

    const autoAllowed = this.config.autoApproveIntents?.includes(slots.intent) ?? false;
    const notice: GateNotice = autoAllowed
      ? {
          status: 'pass',
          layer: 'layer3_human',
          code: 'AUTO_APPROVED_INTENT',
          reason: `Query auto-approved by config for intent "${slots.intent}" after passing Layer 1 (awaiting Layer 2 blind audit).`,
          renderedQuery: layer1.renderedQuery,
          queryHash: layer1.queryHash,
        }
      : {
          status: 'needs_approval',
          layer: 'layer3_human',
          code: 'AWAITING_HUMAN_APPROVAL',
          reason:
            'Query passed Layer 1; run Layer 2 blind local audit and obtain human approval before sending to Tier 2.',
          fixHint: 'Reply to approve this 1-line query, or cancel to keep the review offline.',
          renderedQuery: layer1.renderedQuery,
          queryHash: layer1.queryHash,
        };
    this.recordAudit(nowMs, layer1.queryHash, slots.intent, slots.authority, notice);
    return { notice };
  }

  /** Marks an approved outbound query as dispatched so it counts toward the per-review budget cap. */
  recordDispatch(queryHash: string): void {
    this.sentHashes.add(queryHash);
  }

  /** Scrubs and caches a returning Tier 2 Fact Card. */
  ingestReturn(
    input: RawFactCardInput,
    expectedAuthority: string,
    nowMs: number,
  ): { ok: true; card: FactCard } | { ok: false; notice: GateNotice } {
    const result = scrubFactCard(input, expectedAuthority, nowMs, this.config);
    if (!result.ok) {
      this.recordAudit(nowMs, input.queryHash, input.intent, expectedAuthority, result.notice);
      return result;
    }
    this.cache.set(result.card);
    return result;
  }

  getAuditLog(): readonly CleanRoomAuditEntry[] {
    return this.audit;
  }

  private recordAudit(nowMs: number, queryHash: string, intent: string, authority: string, notice: GateNotice): void {
    this.audit.push({
      atMs: nowMs,
      queryHash,
      intent,
      authority: normaliseAuthority(authority),
      status: notice.status,
      layer: notice.layer,
      code: notice.code,
    });
  }
}
