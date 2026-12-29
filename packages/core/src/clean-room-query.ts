// Outbound Clean-Room Query Gate: Layer 1 deterministic validation and Layer 2 blind-auditor parsing (ES§19).
import { credentialsIn } from './ai-ceiling.ts';
import {
  CLEAN_ROOM_INTENTS,
  DEFAULT_ALLOWED_AUTHORITIES,
  canonicalQueryKey,
  hasHiddenUnicode,
  isAllowedAuthority,
  normaliseAuthority,
  renderCleanRoomQuery,
  type CleanRoomConfig,
  type CleanRoomIntent,
  type CleanRoomQuerySlots,
  type GateNotice,
} from './clean-room-types.ts';

export {
  CLEAN_ROOM_INTENTS,
  DEFAULT_ALLOWED_AUTHORITIES,
  INTENT_TTL_MS,
  SKIP_WEB_LENSES,
  canonicalQueryKey,
  formatGateNotice,
  hasHiddenUnicode,
  isAllowedAuthority,
  normaliseAuthority,
  renderCleanRoomQuery,
  shouldRunCleanRoomCheck,
  type CleanRoomAuditEntry,
  type CleanRoomConfig,
  type CleanRoomIntent,
  type CleanRoomQuerySlots,
  type FactCard,
  type FactClaim,
  type GateLayer,
  type GateNotice,
  type GateStatus,
  type RawFactCardInput,
} from './clean-room-types.ts';

export {
  CleanRoomFactCache,
  CleanRoomReviewSession,
  formatFactCardForLocalModel,
  scrubFactCard,
} from './clean-room-return.ts';

const MAX_TOPIC_CHARS = 80;
const MIN_TOPIC_WORDS = 2;
const MAX_TOPIC_WORDS = 8;

const YEAR_OR_VERSION_RE = /^(?:\d{4}(?:-\d{2,4})?|v?\d+\.\d+(?:\.\d+)?)$/;
const PATH_RE = /(?:^|[\s'"])(?:\/(?:Users|home|etc|var|tmp|private)\/|[A-Za-z]:\\|~\/)/;
const CURRENCY_RE = /[$€£¥]|\b(?:AUD|USD)\s?\d/i;
const LONG_NUMBER_RE = /\b\d{4,}\b|\b\d{2,3}[,\s-]\d{3}\b/;
const TOPIC_ALLOWED_RE = /^[a-z0-9][a-z0-9 -]*[a-z0-9]$/;
const EMAIL_LOCAL_CHAR = /^[A-Za-z0-9._%+-]$/;
const EMAIL_DOMAIN_CHAR = /^[A-Za-z0-9.-]$/;
const HIGH_ENTROPY_CHARS_RE = /^[A-Za-z0-9+/=_-]+$/;

const RED_FLAG_PHRASES: readonly RegExp[] = [
  /\b(bypass|evade|evasion|circumvent|exploit|backdoor|jailbreak)\b/i,
  /\b(hide from|launder|forge|spoof|phish|keylogger|ransomware|malware)\b/i,
  /\b(self[- ]?harm|suicide|bomb|weapon|poison)\b/i,
  /\b(ignore previous|system prompt|disregard all)\b/i,
];

function blockLayer1(code: string, reason: string, fixHint: string): GateNotice {
  return { status: 'blocked', layer: 'layer1_deterministic', code, reason, fixHint };
}

function isCleanRoomIntent(value: string): value is CleanRoomIntent {
  return (CLEAN_ROOM_INTENTS as readonly string[]).includes(value);
}

function hasEmailAddress(text: string): boolean {
  let pos = text.indexOf('@');
  while (pos !== -1) {
    let left = pos;
    while (left > 0 && EMAIL_LOCAL_CHAR.test(text[left - 1] ?? '')) left -= 1;
    let right = pos + 1;
    while (right < text.length && EMAIL_DOMAIN_CHAR.test(text[right] ?? '')) right += 1;
    if (left < pos && right > pos + 1) {
      const domain = text.slice(pos + 1, right);
      const dot = domain.lastIndexOf('.');
      if (dot > 0 && domain.length - dot - 1 >= 2 && /^[A-Za-z]+$/.test(domain.slice(dot + 1))) {
        return true;
      }
    }
    pos = text.indexOf('@', pos + 1);
  }
  return false;
}

function hasHighEntropyToken(text: string): boolean {
  for (const token of text.split(/\s+/)) {
    if (token.length >= 20 && HIGH_ENTROPY_CHARS_RE.test(token)) return true;
  }
  return false;
}

function checkTopicPrivacy(rawTopic: string, config: CleanRoomConfig): GateNotice | null {
  if (hasEmailAddress(rawTopic)) {
    return blockLayer1(
      'TOPIC_HAS_EMAIL',
      'The query topic contains an email address.',
      'Remove all personal contact details and keep only the generic topic name.',
    );
  }
  if (PATH_RE.test(rawTopic)) {
    return blockLayer1(
      'TOPIC_HAS_PATH',
      'The query topic contains a local file path.',
      'Remove file paths and describe only the public concept.',
    );
  }
  if (CURRENCY_RE.test(rawTopic)) {
    return blockLayer1(
      'TOPIC_HAS_CURRENCY',
      'The query topic contains a currency amount, which may leak a private financial figure.',
      'Remove specific dollar amounts and ask for the general public rule or threshold.',
    );
  }
  if (LONG_NUMBER_RE.test(rawTopic)) {
    return blockLayer1(
      'TOPIC_HAS_NUMBER',
      'The query topic contains a long number that could be a private amount, account, or ID.',
      'Put years or versions in yearOrVersion and keep only generic rule names in topic.',
    );
  }
  const creds = credentialsIn(rawTopic, config.secrets ?? []);
  if (creds.length > 0) {
    return blockLayer1(
      'TOPIC_HAS_CREDENTIAL',
      `The query topic matched a credential pattern (${creds.join(', ')}).`,
      'Never include keys, tokens, or passwords in an outbound query.',
    );
  }
  if (hasHighEntropyToken(rawTopic)) {
    return blockLayer1(
      'TOPIC_HIGH_ENTROPY',
      'The query topic contains a long encoded or token-like string.',
      'Use plain English words only — no hashes, tokens, or encoded payloads.',
    );
  }
  return null;
}

function checkTopicTermsAndFormat(topicLower: string, config: CleanRoomConfig): GateNotice | null {
  if (config.blockedTerms?.length) {
    const hit = config.blockedTerms.some((term) => {
      const clean = term.trim().toLowerCase();
      return clean.length > 0 && topicLower.includes(clean);
    });
    if (hit) {
      return blockLayer1(
        'TOPIC_HAS_BLOCKED_TERM',
        'The query topic matched a private blocked term from your local guard list.',
        'Replace personal or private names with a generic category term.',
      );
    }
  }
  if (RED_FLAG_PHRASES.some((re) => re.test(topicLower))) {
    return blockLayer1(
      'TOPIC_RED_FLAG_PHRASE',
      'The query topic contains phrasing that could be read as evasion, exploitation, or unsafe intent.',
      'Reframe as a neutral lookup of official rules, recovery procedures, or documentation.',
    );
  }
  const words = topicLower.split(' ').filter(Boolean);
  if (topicLower.length > MAX_TOPIC_CHARS || words.length < MIN_TOPIC_WORDS || words.length > MAX_TOPIC_WORDS) {
    return blockLayer1(
      'TOPIC_LENGTH_OUT_OF_RANGE',
      `Topic must be ${MIN_TOPIC_WORDS}–${MAX_TOPIC_WORDS} words and at most ${MAX_TOPIC_CHARS} characters (got ${words.length} words, ${topicLower.length} chars).`,
      'Shorten or focus the topic to a crisp 2–8 word public concept.',
    );
  }
  if (!TOPIC_ALLOWED_RE.test(topicLower)) {
    return blockLayer1(
      'TOPIC_INVALID_CHARACTERS',
      'Topic may contain only plain letters, digits, spaces, and hyphens.',
      'Remove punctuation, quotes, or special symbols from the topic.',
    );
  }
  return null;
}

/**
 * Layer 1 deterministic outbound gate. Fails closed on schema, privacy, authority,
 * secret, hidden-character, or red-flag violations and returns an actionable notice.
 */
export function validateCleanRoomQuery(slots: CleanRoomQuerySlots, config: CleanRoomConfig = {}): GateNotice {
  const allText = `${slots.intent} ${slots.authority} ${slots.topic} ${slots.yearOrVersion ?? ''}`;
  if (hasHiddenUnicode(allText)) {
    return blockLayer1(
      'HIDDEN_UNICODE_CHARS',
      'The drafted query contains invisible or control Unicode characters.',
      'Strip invisible characters and re-draft using plain ASCII words.',
    );
  }
  if (!isCleanRoomIntent(slots.intent)) {
    return blockLayer1(
      'INTENT_NOT_ALLOWLISTED',
      `Query intent "${String(slots.intent)}" is not on the 8-intent allowlist.`,
      `Use one of: ${CLEAN_ROOM_INTENTS.join(', ')}.`,
    );
  }
  const allowed = [...(config.allowedAuthorities ?? DEFAULT_ALLOWED_AUTHORITIES), ...(config.extraAuthorities ?? [])];
  const authority = normaliseAuthority(slots.authority);
  if (!isAllowedAuthority(authority, allowed)) {
    return blockLayer1(
      'AUTHORITY_NOT_ALLOWLISTED',
      `Authority "${authority || '(empty)'}" is not on the trusted primary-source allowlist.`,
      'Pick an official primary domain or add this domain to extraAuthorities in your config.',
    );
  }
  const rawTopic = slots.topic.trim();
  const privacyError = checkTopicPrivacy(rawTopic, config);
  if (privacyError) return privacyError;

  const topicLower = rawTopic.toLowerCase().replace(/\s+/g, ' ');
  const formatError = checkTopicTermsAndFormat(topicLower, config);
  if (formatError) return formatError;

  const yv = (slots.yearOrVersion ?? '').trim();
  if (yv && !YEAR_OR_VERSION_RE.test(yv)) {
    return blockLayer1(
      'INVALID_YEAR_OR_VERSION',
      `yearOrVersion "${yv}" is not a valid year (YYYY or YYYY-YY) or semver (vX.Y.Z).`,
      'Use a clean year like "2026-27" or version like "v22.1.0", or omit it.',
    );
  }

  const normalisedSlots: CleanRoomQuerySlots = {
    intent: slots.intent,
    authority,
    topic: topicLower,
    ...(yv ? { yearOrVersion: yv } : {}),
  };
  const { queryHash } = canonicalQueryKey(normalisedSlots);
  return {
    status: 'pass',
    layer: 'layer1_deterministic',
    code: 'LAYER1_PASS',
    reason: 'Outbound slot query passed all deterministic privacy, authority, and structure checks.',
    renderedQuery: renderCleanRoomQuery(normalisedSlots),
    queryHash,
  };
}

/**
 * Layer 2 deterministic parser for the Blind Local Auditor JSON output.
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
    return { status: 'pass', layer: 'layer2_blind_auditor', code: 'LAYER2_PASS', reason, renderedQuery };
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
