// Return-path Fact Card scrubber, local TTL cache, and per-review session controller (ES§19).
import {
  DAY_MS,
  INTENT_TTL_MS,
  hasHiddenUnicode,
  isAllowedAuthority,
  normaliseAuthority,
  type CleanRoomAuditEntry,
  type CleanRoomConfig,
  type CleanRoomQuerySlots,
  type FactCard,
  type FactClaim,
  type GateNotice,
  type RawFactCardInput,
} from './clean-room-types.ts';
import { validateCleanRoomQuery } from './clean-room-query.ts';

const MAX_CLAIMS = 5;
const MAX_CLAIM_CHARS = 300;
const DEFAULT_MAX_QUERIES = 3;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS_HOST_RE = /^https:\/\/([a-z0-9.-]+)(?::\d+)?(?:\/|\?|#|$)/i;

const RETURN_INJECTION_PATTERNS: readonly RegExp[] = [
  /ignore (?:all )?previous instructions/i,
  /disregard (?:all )?(?:prior|previous|above)/i,
  /you are now /i,
  /\bsystem prompt\b/i,
  /<\/?(?:system|assistant|user|untrusted_reference_facts)\b/i,
  /\bexecute (?:this )?command\b/i,
];

function blockReturn(code: string, reason: string, fixHint: string): { ok: false; notice: GateNotice } {
  return { ok: false, notice: { status: 'blocked', layer: 'return_scrubber', code, reason, fixHint } };
}

function validateSingleClaim(
  claim: FactClaim,
  authority: string,
): { ok: true; claim: FactClaim } | { ok: false; notice: GateNotice } {
  const fact = (claim.fact ?? '').trim();
  if (!fact || fact.length > MAX_CLAIM_CHARS) {
    return blockReturn(
      'RETURN_CLAIM_LENGTH',
      `Each Fact Card claim must be 1–${MAX_CLAIM_CHARS} characters (got ${fact.length}).`,
      'Truncate or summarise each returned claim to a single short factual statement.',
    );
  }
  if (hasHiddenUnicode(fact) || hasHiddenUnicode(claim.sourceUrl ?? '')) {
    return blockReturn(
      'RETURN_HIDDEN_CHARS',
      'Returned web fact contained hidden Unicode control characters.',
      'Discard this web result — it may contain smuggled instructions.',
    );
  }
  const normalisedFact = fact.replace(/\s+/g, ' ');
  if (RETURN_INJECTION_PATTERNS.some((re) => re.test(normalisedFact))) {
    return blockReturn(
      'RETURN_INJECTION_PATTERN',
      'Returned web fact matched a prompt-injection pattern and was rejected before entering Tier 1.',
      'Discard this source or re-verify from a clean official page.',
    );
  }
  const urlMatch = HTTPS_HOST_RE.exec(claim.sourceUrl.trim());
  if (!urlMatch || !urlMatch[1]) {
    return blockReturn(
      'RETURN_INVALID_URL',
      `Returned source URL "${claim.sourceUrl}" is not a valid https:// URL.`,
      'Require a valid https:// URL from the requested primary authority.',
    );
  }
  const urlHost = normaliseAuthority(urlMatch[1]);
  if (!isAllowedAuthority(urlHost, [authority])) {
    return blockReturn(
      'RETURN_HOST_MISMATCH',
      `Returned link host "${urlHost}" does not match requested primary authority "${authority}" over HTTPS.`,
      `Only accept claims backed by https://${authority} (or its official subdomains).`,
    );
  }
  if (!ISO_DATE_RE.test(claim.publishedDate) || !ISO_DATE_RE.test(claim.checkedDate)) {
    return blockReturn(
      'RETURN_MISSING_DATE',
      'Returned claim is missing a valid YYYY-MM-DD publishedDate or checkedDate.',
      'Include both publishedDate and checkedDate in YYYY-MM-DD format.',
    );
  }
  return {
    ok: true,
    claim: {
      fact,
      sourceUrl: claim.sourceUrl.trim(),
      publishedDate: claim.publishedDate,
      checkedDate: claim.checkedDate,
    },
  };
}

/**
 * Return-path scrubber (Tier 2 -> Tier 1). Validates Fact Card structure, claim lengths,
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
    return blockReturn(
      'RETURN_CLAIMS_LIMIT',
      `Fact Card must hold 1–${MAX_CLAIMS} claims (received ${claims.length}).`,
      'Ask Tier 2 to condense findings to at most 5 short factual claims.',
    );
  }
  const cleanClaims: FactClaim[] = [];
  for (const claim of claims) {
    const checked = validateSingleClaim(claim, authority);
    if (!checked.ok) return checked;
    cleanClaims.push(checked.claim);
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
