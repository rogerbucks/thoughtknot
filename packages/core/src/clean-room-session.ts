// Local TTL Fact Cache and per-review session for the Clean-Room Query Gate.
// Enforces cache-first lookup, per-review outbound cap, human approval, and audit logging.
import { normaliseAuthority, validateCleanRoomQuery } from './clean-room-query.ts';
import {
  DAY_MS,
  type CleanRoomAuditEntry,
  type CleanRoomConfig,
  type CleanRoomQuerySlots,
  type FactCard,
  type GateNotice,
  type RawFactCardInput,
} from './clean-room-types.ts';
import { scrubFactCard } from './clean-room-return.ts';

const DEFAULT_MAX_QUERIES = 3;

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

/** Per-review session enforcing cache-first lookup, budget cap, Layer 3 approval, and audit log. */
export class CleanRoomReviewSession {
  private readonly sentHashes = new Set<string>();
  private readonly audit: CleanRoomAuditEntry[] = [];
  private readonly config: CleanRoomConfig;
  private readonly cache: CleanRoomFactCache;

  constructor(config: CleanRoomConfig = {}, cache: CleanRoomFactCache = new CleanRoomFactCache()) {
    this.config = config;
    this.cache = cache;
  }

  /** Evaluates an outbound query through Cache, Layer 1, Budget Cap, and Layer 3 approval. */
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

  /** Marks an approved outbound query as dispatched so it counts toward the budget cap. */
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

  /** Returns the append-only audit log for this review session. */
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
