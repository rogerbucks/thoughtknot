// Return-path scrubber and chat notice formatting for the Clean-Room Query Gate.
// Validates incoming Tier 2 Fact Cards before they enter Tier 1.
import { hasHiddenUnicode, isAllowedAuthority, normaliseAuthority } from './clean-room-query.ts';
import {
  INTENT_TTL_MS,
  type CleanRoomConfig,
  type FactCard,
  type FactClaim,
  type GateNotice,
  type RawFactCardInput,
} from './clean-room-types.ts';

const MAX_CLAIMS = 5;
const MAX_CLAIM_CHARS = 300;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const HTTPS_HOST_RE = /^https:\/\/([a-z0-9-]+(?:\.[a-z0-9-]+)+)(?::\d{1,5})?(?:[/?#]|$)/i;

const RETURN_INJECTION_MARKERS: readonly string[] = [
  'ignore previous instructions',
  'ignore all previous instructions',
  'disregard previous',
  'disregard all previous',
  'disregard prior',
  'disregard all prior',
  'you are now ',
  'system prompt',
  '<system',
  '</system',
  '<assistant',
  '</assistant',
  '<user',
  '</user',
  '<untrusted_reference_facts',
  '</untrusted_reference_facts',
  'execute command',
  'execute this command',
];

function blockReturn(code: string, reason: string, fixHint: string): { ok: false; notice: GateNotice } {
  return { ok: false, notice: { status: 'blocked', layer: 'return_scrubber', code, reason, fixHint } };
}

function hasReturnInjection(fact: string): boolean {
  const collapsed = fact.toLowerCase().replace(/\s+/g, ' ');
  return RETURN_INJECTION_MARKERS.some((marker) => collapsed.includes(marker));
}

/** Validates an incoming Tier 2 Fact Card against size, host, date, and safety rules. */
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
    const fact = (claim.fact ?? '').trim();
    if (!fact || fact.length > MAX_CLAIM_CHARS) {
      return blockReturn(
        'RETURN_CLAIM_LENGTH',
        `Each Fact Card claim must be 1–${MAX_CLAIM_CHARS} characters (got ${fact.length}).`,
        'Truncate or summarize each returned claim to a single short factual statement.',
      );
    }
    if (hasHiddenUnicode(fact) || hasHiddenUnicode(claim.sourceUrl ?? '')) {
      return blockReturn(
        'RETURN_HIDDEN_CHARS',
        'Returned web fact contained hidden Unicode control characters.',
        'Discard this web result — it may contain smuggled instructions.',
      );
    }
    if (hasReturnInjection(fact)) {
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

/** Wraps a scrubbed Fact Card in an untrusted-data envelope for the local Tier 1 model. */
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
