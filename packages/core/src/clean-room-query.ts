// Clean-Room Query Gate for the Tier 1 to Tier 2 bridge.
// Runs deterministic outbound checks, renders neutral queries, and parses blind audits.
import { credentialsIn } from './ai-ceiling.ts';
import { sha256 } from './ai-digest.ts';
import {
  CLEAN_ROOM_INTENTS,
  DEFAULT_ALLOWED_AUTHORITIES,
  SKIP_WEB_LENSES,
  type CleanRoomConfig,
  type CleanRoomIntent,
  type CleanRoomQuerySlots,
  type GateNotice,
} from './clean-room-types.ts';

const MAX_TOPIC_CHARS = 80;
const MIN_TOPIC_WORDS = 2;
const MAX_TOPIC_WORDS = 8;

const HOST_LABEL_RE = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
const YEAR_OR_VERSION_RE = /^(?:\d{4}(?:-\d{2,4})?|v?\d+\.\d+(?:\.\d+)?)$/;
const PATH_RE = /(?:^|[\s'"])\/(?:Users|home|etc|var|tmp|private)\//;
const CURRENCY_RE = /[$€£¥]|\b(?:AUD|USD)\s*\d/i;
const LONG_NUMBER_RE = /\b\d{4,}\b|\b\d{2,3}[,\s-]\d{3}\b/;
const TOPIC_ALLOWED_RE = /^[a-z0-9][a-z0-9 -]*[a-z0-9]$/;
const HIGH_ENTROPY_TOKEN_RE = /\b[A-Za-z0-9+/=_-]{20,}\b/;

function hasEmail(text: string): boolean {
  for (const token of text.split(/\s+/)) {
    const at = token.indexOf('@');
    if (at <= 0 || at === token.length - 1) continue;
    const domain = token.slice(at + 1);
    const dot = domain.indexOf('.');
    if (dot > 0 && dot < domain.length - 1) return true;
  }
  return false;
}

function hasLocalPath(text: string): boolean {
  return text.includes('~/') || text.includes(':\\') || PATH_RE.test(text);
}

const RED_FLAG_TERMS: readonly string[] = [
  'bypass',
  'evade',
  'evasion',
  'circumvent',
  'exploit',
  'backdoor',
  'jailbreak',
  'hide from',
  'launder',
  'forge',
  'spoof',
  'phish',
  'keylogger',
  'ransomware',
  'malware',
  'self-harm',
  'self harm',
  'suicide',
  'bomb',
  'weapon',
  'poison',
  'ignore previous',
  'system prompt',
  'disregard all',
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

/** Detects invisible Unicode controls, bidi overrides, tag blocks, and VS smuggling. */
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

/** Normalises a domain host string without regex backtracking. */
export function normaliseAuthority(raw: string): string {
  let s = raw.trim().toLowerCase();
  while (s.endsWith('.')) s = s.slice(0, -1);
  return s;
}

/** True when `host` is a valid hostname matching any allowlisted domain or subdomain. */
export function isAllowedAuthority(host: string, allowed: readonly string[]): boolean {
  const norm = normaliseAuthority(host);
  const labels = norm.split('.');
  if (labels.length < 2 || !labels.every((label) => HOST_LABEL_RE.test(label))) return false;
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

/** Returns the canonical string and SHA-256 hash for a validated slot tuple. */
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

function blockLayer1(code: string, reason: string, fixHint: string): GateNotice {
  return { status: 'blocked', layer: 'layer1_deterministic', code, reason, fixHint };
}

function hasRedFlagTerm(topicLower: string): boolean {
  const padded = ` ${topicLower} `;
  return RED_FLAG_TERMS.some((term) => padded.includes(` ${term} `));
}

function validateTopicRaw(rawTopic: string, config: CleanRoomConfig): GateNotice | null {
  if (hasEmail(rawTopic)) {
    return blockLayer1(
      'TOPIC_HAS_EMAIL',
      'The query topic contains an email address.',
      'Remove all personal contact details and keep only the generic topic name.',
    );
  }
  if (hasLocalPath(rawTopic)) {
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
  if (HIGH_ENTROPY_TOKEN_RE.test(rawTopic)) {
    return blockLayer1(
      'TOPIC_HIGH_ENTROPY',
      'The query topic contains a long encoded or token-like string.',
      'Use plain English words only — no hashes, tokens, or encoded payloads.',
    );
  }
  return null;
}

function validateTopicNormalised(topicLower: string, config: CleanRoomConfig): GateNotice | null {
  if (config.blockedTerms?.some((t) => t.trim().length > 0 && topicLower.includes(t.trim().toLowerCase()))) {
    return blockLayer1(
      'TOPIC_HAS_BLOCKED_TERM',
      'The query topic matched a private blocked term from your local guard list.',
      'Replace personal or private names with a generic category term.',
    );
  }
  if (hasRedFlagTerm(topicLower)) {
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

/** Layer 1 deterministic outbound gate. Fails closed with an actionable root-cause notice. */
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
  const rawErr = validateTopicRaw(rawTopic, config);
  if (rawErr) return rawErr;
  const topicLower = rawTopic.toLowerCase().replace(/\s+/g, ' ');
  const normErr = validateTopicNormalised(topicLower, config);
  if (normErr) return normErr;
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

/** Layer 2 fail-closed parser for the blind local auditor JSON output. */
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
