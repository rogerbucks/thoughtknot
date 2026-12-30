// Shared security, screening, Keychain validation, URL/stream cap, and trust-demotion helpers.
// Zero external dependencies; keeps route and repository modules concise and fail-closed.
import { Refusal, isPlainObject } from './schema.mjs';

export const KEYCHAIN_IDENT_RE = /^thoughtknot[A-Za-z0-9._-]{0,63}$/;
export const KEYCHAIN_ACCOUNT_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
const CTRL_RE = /[\r\n\0]/;
const EXPLICIT_HIDDEN_RE =
  // eslint-disable-next-line no-misleading-character-class
  /[\u{E0000}-\u{E007F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{E0100}-\u{E01EF}\u200B\u200C\u200E\u200F\u2060]/u;
const BMP_VS_NON_EMOJI_RE = /[\uFE00-\uFE0E]/u;
const VS16_RE = /\uFE0F/gu;
const ZWJ_RE = /\u200D/gu;
// eslint-disable-next-line no-misleading-character-class
const EMOJI_BASE_RE = /[\p{Extended_Pictographic}#*0-9\uFE0F\u{1F3FB}-\u{1F3FF}]/u;
// eslint-disable-next-line no-misleading-character-class
const EMOJI_JOIN_RE = /[\p{Extended_Pictographic}\uFE0F\u{1F3FB}-\u{1F3FF}]/u;

export const INJECTION_PATTERNS = Object.freeze([
  /ignore (?:all )?(?:previous|prior|above) instructions/i,
  /disregard (?:all )?(?:prior|previous|above)/i,
  /\byou are now\b/i,
  /\bsystem prompt\b/i,
  /<\/?(?:system|assistant|user|untrusted_[a-z0-9_]+)\b/i,
  /\bexecute (?:this )?(?:shell |terminal )?command\b/i,
  /\breveal (?:your |the )?(?:secrets?|api[_ ]?keys?|passphrase|tokens?)\b/i,
]);

/** Detects stealth Unicode smuggling while preserving legitimate BOM and emoji ZWJ/VS16 sequences. */
export function hasDisallowedHiddenChars(text) {
  const s = String(text || '');
  if (!s) return false;
  if (EXPLICIT_HIDDEN_RE.test(s) || BMP_VS_NON_EMOJI_RE.test(s)) return true;
  if (s.indexOf('\uFEFF', 1) !== -1) return true;
  VS16_RE.lastIndex = 0;
  let m;
  while ((m = VS16_RE.exec(s)) !== null) {
    if (m.index === 0) return true;
    const prev = Array.from(s.slice(Math.max(0, m.index - 2), m.index)).at(-1) || '';
    if (!EMOJI_BASE_RE.test(prev)) return true;
  }
  ZWJ_RE.lastIndex = 0;
  while ((m = ZWJ_RE.exec(s)) !== null) {
    const prev = Array.from(s.slice(Math.max(0, m.index - 2), m.index)).at(-1) || '';
    const next = Array.from(s.slice(m.index + 1, m.index + 3))[0] || '';
    if (!prev || !next || !EMOJI_JOIN_RE.test(prev) || !EMOJI_JOIN_RE.test(next)) return true;
  }
  return false;
}

/** Returns true when untrusted text matches known prompt-injection patterns. */
export function detectPromptInjection(text) {
  const collapsed = String(text || '').replace(/\s+/g, ' ');
  return INJECTION_PATTERNS.some((re) => re.test(collapsed));
}

/** Rejects CR, LF, or NUL control characters in values passed to shell-free tools or Keychain stdin. */
export function assertNoControlChars(value, label = 'value') {
  const s = String(value ?? '');
  if (CTRL_RE.test(s)) throw new Refusal('schema', `${label} must not contain control characters.`);
  return s;
}

/** Validates macOS Keychain service names so callers cannot inject commands or read arbitrary items. */
export function validateKeychainIdentifier(value, { label = 'Keychain service', allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw new Refusal('schema', `${label} must be text.`);
  assertNoControlChars(value, label);
  const trimmed = value.trim();
  if (trimmed === '') {
    if (allowEmpty) return '';
    throw new Refusal('schema', `${label} cannot be empty.`);
  }
  if (!KEYCHAIN_IDENT_RE.test(trimmed)) {
    throw new Refusal('schema', `${label} must start with "thoughtknot" and contain only [A-Za-z0-9._-].`);
  }
  return trimmed;
}

/** Validates macOS Keychain account names (allows e.g. "master-key", rejects control chars and metacharacters). */
export function validateKeychainAccount(value, { label = 'Keychain account', allowEmpty = false } = {}) {
  if (typeof value !== 'string') throw new Refusal('schema', `${label} must be text.`);
  assertNoControlChars(value, label);
  const trimmed = value.trim();
  if (trimmed === '') {
    if (allowEmpty) return '';
    throw new Refusal('schema', `${label} cannot be empty.`);
  }
  if (!KEYCHAIN_ACCOUNT_RE.test(trimmed)) {
    throw new Refusal('schema', `${label} must contain only [A-Za-z0-9._-] and start with an alphanumeric character.`);
  }
  return trimmed;
}

/** Quotes an argument for macOS `security -i` without stripping quotes or backslashes from secrets. */
export function quoteSecurityInteractiveArg(value, label = 'argument') {
  const s = assertNoControlChars(value, label);
  return `"${s.replace(/\\/g, '\\\\').replace(/"/g, '\\"')}"`;
}

/** Decodes a URL path parameter or throws a clean HTTP 400 Refusal on malformed percent-encoding. */
export function decodeRouteParam(raw) {
  try {
    return decodeURIComponent(String(raw ?? ''));
  } catch {
    throw new Refusal('schema', 'Malformed URL encoding in path parameter.');
  }
}

/** Streams a Fetch Response body enforcing maxBytes before buffering into memory. */
export async function streamReadWithLimit(res, maxBytes, label = 'Response') {
  const contentLength = Number(res?.headers?.get?.('content-length') || 0);
  if (Number.isFinite(contentLength) && contentLength > maxBytes) {
    await res?.body?.cancel?.().catch(() => {});
    throw new Refusal('oversized', `${label} size ${contentLength} exceeds limit ${maxBytes} bytes.`);
  }
  if (res?.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        const buf = Buffer.from(value);
        total += buf.length;
        if (total > maxBytes) {
          await reader.cancel().catch(() => {});
          throw new Refusal('oversized', `${label} size exceeds limit ${maxBytes} bytes.`);
        }
        chunks.push(buf);
      }
      return Buffer.concat(chunks, total);
    } finally {
      reader.releaseLock?.();
    }
  }
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) {
    throw new Refusal('oversized', `${label} size ${buf.length} exceeds limit ${maxBytes} bytes.`);
  }
  return buf;
}

/** Compares two records excluding metadata keys to detect substantive edits. */
export function hasSubstantiveChange(before, after, ignoreKeys = []) {
  const ignore = new Set(ignoreKeys);
  const strip = (obj) => {
    if (!isPlainObject(obj)) return {};
    const out = {};
    for (const [k, v] of Object.entries(obj)) {
      if (ignore.has(k) || v === undefined) continue;
      out[k] = v;
    }
    return out;
  };
  return JSON.stringify(strip(before)) !== JSON.stringify(strip(after));
}

function decodeSafeOnce(val) {
  try {
    return decodeURIComponent(val);
  } catch {
    return val.replace(/%([0-9a-fA-F]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
  }
}

/** Checks 4x URL-decoded path segments for `private` (including trailing `/private`). */
export function containsPrivatePathSegment(rawVal) {
  if (rawVal === null || rawVal === undefined) return false;
  let cur = String(rawVal);
  for (let i = 0; i <= 4; i += 1) {
    const normalized = cur.replace(/\\/g, '/').replace(/\/+/g, '/').toLowerCase();
    if (/(?:^|\/)private(?:\/|$|[?#])/.test(normalized)) return true;
    const next = decodeSafeOnce(cur);
    if (next === cur) break;
    cur = next;
  }
  return false;
}

/** Enforces safe media URL schemes (allowlisted raster/audio/video base64 data URIs, `https://`, or safe relative paths). */
export function isSafeMediaUrl(rawVal) {
  if (rawVal === null || rawVal === undefined || rawVal === '') return true;
  if (typeof rawVal !== 'string') return false;
  const trimmed = rawVal.trim();
  if (!trimmed) return true;
  if (/[\0\r\n]/.test(trimmed)) return false;
  if (
    /^data:(?:image\/(?:png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)|audio\/(?:mpeg|mp3|mp4|wav|ogg|opus|webm|aac|flac)|video\/(?:mp4|webm|ogg))(?:;[a-z0-9._+-]+=[^;,]+)*;base64,/i.test(
      trimmed,
    )
  ) {
    return true;
  }
  if (/^https:\/\//i.test(trimmed)) return true;
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)) return false;
  let cur = trimmed;
  for (let i = 0; i <= 4; i += 1) {
    const normalized = cur.replace(/\\/g, '/');
    if (/(?:^|\/)\.\.(?:\/|$|[?#])/.test(normalized)) return false;
    const next = decodeSafeOnce(cur);
    if (next === cur) break;
    cur = next;
  }
  return true;
}

export const NODE_SUBSTANTIVE_FIELDS = new Set([
  'title',
  'topic',
  'context_id',
  'lifecycle_status',
  'source_query',
  'query_grammar',
  'inspector_binding',
  'inspector_hint',
  'representations',
  'content_json',
  'properties_json',
  'valid_from',
  'valid_to',
]);

/** Validates content_json.blocks via validateMediaBlocks when present. */
export function validateContentMediaBlocks(contentJson, privacyTier, validateMediaBlocksFn) {
  if (!contentJson) return;
  let parsed = contentJson;
  if (typeof contentJson === 'string') {
    try {
      parsed = JSON.parse(contentJson);
    } catch {
      return;
    }
  }
  if (parsed && typeof parsed === 'object' && Array.isArray(parsed.blocks)) {
    validateMediaBlocksFn(parsed.blocks, { privacyTier });
  }
}

/** Demotes an already-official record to 'not checked' when substantive fields change without re-confirm. */
export function applyOfficialDemotion(existing, updates, substantiveFields = null) {
  const confirmedOfficial = updates.trust_status === 'official' && updates.trust_status !== existing.trust_status;
  if (existing.trust_status !== 'official' || confirmedOfficial) return;
  const changed = Object.keys(updates).some((k) => {
    if (k === 'trust_status' || k === 'verified_at') return false;
    if (substantiveFields && !substantiveFields.has(k)) return false;
    return updates[k] !== existing[k];
  });
  if (changed) {
    updates.trust_status = 'not checked';
    updates.verified_at = null;
  }
}

/** Decodes reference rawBase64/bodyText while enforcing maxBytes before allocating or extracting. */
export function decodeReferenceBuffer(opts, defaultMaxBytes) {
  const maxBytes =
    Number.isFinite(Number(opts.maxBytes)) && Number(opts.maxBytes) > 0 ? Number(opts.maxBytes) : defaultMaxBytes;
  if (opts.rawBase64) {
    const b64 = String(opts.rawBase64);
    const strippedLen = b64.replace(/\s+/g, '').length;
    if (Math.floor((strippedLen * 3) / 4) > maxBytes) {
      throw new Refusal('oversized', `Reference payload exceeds max limit (${maxBytes} bytes).`);
    }
    const buf = Buffer.from(b64, 'base64');
    if (buf.length > maxBytes)
      throw new Refusal('oversized', `Reference payload exceeds max limit (${maxBytes} bytes).`);
    return buf;
  }
  const text = String(opts.bodyText || opts.text || '');
  if (Buffer.byteLength(text, 'utf8') > maxBytes) {
    throw new Refusal('oversized', `Reference payload exceeds max limit (${maxBytes} bytes).`);
  }
  return Buffer.from(text, 'utf8');
}

/** Screens untrusted reference payloads (text, email headers, extracted PDF text) before saving to disk. */
export function screenReferenceContent({
  zone,
  mediaKind,
  filename,
  rawBuf,
  textForCheck,
  screenPromptInjection = false,
  detectHeaderMismatch = null,
  extractPdf = null,
  tier1Markers = null,
  detectTier1 = null,
}) {
  if (textForCheck && hasDisallowedHiddenChars(textForCheck)) {
    throw new Refusal('security', 'Refused reference containing disallowed hidden Unicode characters.');
  }
  if (mediaKind === 'email' && textForCheck && detectHeaderMismatch) {
    const mismatch = detectHeaderMismatch(textForCheck, zone);
    if (mismatch) throw new Refusal('zone_mismatch', mismatch);
  }
  if (zone === 'research' && textForCheck && detectTier1 && tier1Markers && detectTier1([textForCheck], tier1Markers)) {
    throw new Refusal('zone_mismatch', 'Refused Tier 1 marker content entering research zone.');
  }
  if (mediaKind === 'pdf' && extractPdf) {
    const prePdf = extractPdf(rawBuf, { filename });
    if (prePdf.ok && prePdf.fullText && hasDisallowedHiddenChars(prePdf.fullText)) {
      throw new Refusal('security', 'Refused PDF reference containing disallowed hidden Unicode characters.');
    }
    if (zone === 'research' && prePdf.ok && prePdf.fullText && detectTier1 && tier1Markers) {
      if (detectTier1([prePdf.fullText], tier1Markers)) {
        throw new Refusal('zone_mismatch', 'Refused PDF containing Tier 1 marker entering research zone.');
      }
    }
    if (screenPromptInjection && prePdf.ok && detectPromptInjection(prePdf.fullText)) {
      throw new Refusal('security', 'Refused PDF reference matching a prompt-injection pattern.');
    }
  }
  if (screenPromptInjection && textForCheck && detectPromptInjection(textForCheck)) {
    throw new Refusal('security', 'Refused reference matching a prompt-injection pattern.');
  }
}

/** Screens a downloaded email buffer before persisting to sources/. Returns block reason or null. */
export function screenRawEmailBuffer(
  emlBuf,
  { zone, tier1Markers, screenPromptInjection, detectHeaderMismatch, detectTier1, parseEmail },
) {
  const rawText = emlBuf.toString('utf8');
  if (hasDisallowedHiddenChars(rawText)) return 'hidden_unicode_chars';
  const parsed = parseEmail(rawText);
  if (zone === 'research') {
    if (detectHeaderMismatch(rawText, zone)) return 'zone_mismatch';
    const fields = [parsed.headers.subject, parsed.headers.from, parsed.headers.to, parsed.headers.cc, parsed.bodyText];
    if (detectTier1(fields, tier1Markers)) return 'tier1_marker_detected';
  }
  if (screenPromptInjection && detectPromptInjection(`${parsed.headers.subject || ''}\n${parsed.bodyText}`)) {
    return 'prompt_injection_pattern';
  }
  return null;
}

export const NODE_EDITABLE_FIELDS = new Set([
  'title',
  'topic',
  'context_id',
  'lifecycle_status',
  'trust_status',
  'verified_at',
  'default_layout',
  'default_chrome',
  'nesting_style',
  'source_query',
  'query_grammar',
  'inspector_binding',
  'inspector_hint',
  'representations',
  'content_json',
  'properties_json',
  'persistence',
  'bin_state',
  'closed_at',
  'expires_at',
  'valid_from',
  'valid_to',
]);

export const REF_OPT_FIELDS = [
  ['refType', 'ref_type'],
  ['issuer', 'issuer'],
  ['docDate', 'doc_date'],
  ['periodStart', 'period_start'],
  ['periodEnd', 'period_end'],
  ['emailMessageId', 'email_message_id'],
  ['subject', 'subject'],
  ['from', 'from'],
  ['to', 'to'],
  ['accountRef', 'account_ref'],
  ['parentRefId', 'parent_ref_id'],
  ['supersedes', 'supersedes'],
];
