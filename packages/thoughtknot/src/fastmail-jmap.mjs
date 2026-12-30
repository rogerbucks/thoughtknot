// Low-level JMAP (RFC 8620/8621) HTTP transport and Tier 1 marker helpers for Fastmail intake.
import { streamReadWithLimit } from './core-security.mjs';
import { detectMediaKind } from './intake-validate.mjs';
import { Refusal } from './schema.mjs';

export const DEFAULT_FASTMAIL_SESSION_URL = 'https://api.fastmail.com/jmap/session';
export const JMAP_USING = Object.freeze(['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);
// Fastmail sends some accounts to a regional data centre. Exact names only: a new region must be added here.
const FASTMAIL_REGIONS = ['ams', 'phl', 'stl'];
const ALLOWED_FASTMAIL_HOSTS = new Set([
  'api.fastmail.com',
  'www.fastmailusercontent.com',
  ...FASTMAIL_REGIONS.flatMap((r) => [`${r}.api.fastmail.com`, `${r}-www.fastmailusercontent.com`]),
]);

export const DEFAULT_TIER1_MARKERS = Object.freeze([
  'passport',
  'quarantine',
  'secret',
  'medical',
  'health record',
  'pathology',
  'prescription',
  'birth certificate',
  'driver licence',
  'drivers license',
  'tax file number',
  'password reset',
  'recovery key',
  'private key',
]);

export function assertAllowedJmapUrl(rawUrl, { allowLoopbackForTest = false } = {}) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Refusal('network', `Invalid JMAP URL: ${String(rawUrl)}`);
  }
  if (parsed.username || parsed.password) {
    throw new Refusal('network', 'JMAP endpoint must not embed credentials.');
  }
  const host = parsed.hostname.toLowerCase().replace(/^\[|\]$/g, '');
  const isFastmail = ALLOWED_FASTMAIL_HOSTS.has(host) && (parsed.port === '' || parsed.port === '443');
  const isLoopback = allowLoopbackForTest && LOOPBACK_HOSTS.has(host);
  if (parsed.protocol === 'https:' && isFastmail) return parsed.toString();
  if (isLoopback && (parsed.protocol === 'http:' || parsed.protocol === 'https:')) return parsed.toString();
  throw new Refusal('network', `JMAP endpoint must use https:// on an allowed Fastmail host (port 443): ${rawUrl}`);
}

export function detectTier1Marker(fields, markers = DEFAULT_TIER1_MARKERS) {
  const hay = fields.filter(Boolean).join('\n').toLowerCase();
  for (const marker of markers) {
    const clean = String(marker || '')
      .trim()
      .toLowerCase();
    if (clean && hay.includes(clean)) return clean;
  }
  return null;
}

export function formatAddressList(list) {
  if (!Array.isArray(list)) return '';
  return list
    .map((a) => (a?.name ? `${a.name} <${a.email || ''}>` : String(a?.email || '')))
    .filter(Boolean)
    .join(', ');
}

export function fillDownloadTemplate(template, { accountId, blobId, name, type }) {
  return String(template || '')
    .replace(/\{accountId\}/g, encodeURIComponent(accountId))
    .replace(/\{blobId\}/g, encodeURIComponent(blobId))
    .replace(/\{name\}/g, encodeURIComponent(name || 'file'))
    .replace(/\{type\}/g, encodeURIComponent(type || 'application/octet-stream'));
}

export async function jmapFetchJson(
  fetchImpl,
  url,
  token,
  body = null,
  { signal = null, timeoutMs = 15_000, allowLoopbackForTest = false } = {},
) {
  const safeUrl = assertAllowedJmapUrl(url, { allowLoopbackForTest });
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  const reqSignal = signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;
  const init = {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
    redirect: 'error',
    signal: reqSignal,
  };
  if (body) {
    init.headers['Content-Type'] = 'application/json';
    init.body = JSON.stringify(body);
  }
  const res = await fetchImpl(safeUrl, init);
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Refusal('network', data.detail || `JMAP request failed with HTTP ${res.status}.`);
    err.status = res.status;
    throw err;
  }
  return data;
}

export async function jmapDownloadBlob(
  fetchImpl,
  url,
  token,
  maxBytes,
  { signal = null, timeoutMs = 30_000, allowLoopbackForTest = false } = {},
) {
  const safeUrl = assertAllowedJmapUrl(url, { allowLoopbackForTest });
  const timeoutSig = AbortSignal.timeout(timeoutMs);
  const reqSignal = signal ? AbortSignal.any([signal, timeoutSig]) : timeoutSig;
  const res = await fetchImpl(safeUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: reqSignal,
  });
  if (!res.ok) throw new Refusal('network', `JMAP blob download failed with HTTP ${res.status}.`);
  return streamReadWithLimit(res, maxBytes, 'Attachment');
}

export function findMethodResponse(resp, methodName, callId) {
  const list = Array.isArray(resp?.methodResponses) ? resp.methodResponses : [];
  const hit = list.find((entry) => Array.isArray(entry) && entry[0] === methodName && entry[2] === callId);
  if (!hit) {
    const failed = list.find((entry) => Array.isArray(entry) && entry[0] === 'error' && entry[2] === callId);
    const rawType = String(failed?.[1]?.type || '');
    // Only a plain error name is kept, so server text can never reach a message.
    const type = /^[A-Za-z]{1,40}$/.test(rawType) ? rawType : '';
    const err = new Refusal(
      'network',
      type ? `Fastmail refused ${methodName} (${type}).` : `Missing JMAP response for ${methodName} (${callId}).`,
    );
    err.jmapMethod = methodName;
    err.jmapType = type;
    throw err;
  }
  return hit[1] || {};
}

export function extractInlineAttachments(email) {
  const out = [];
  const seen = new Set();
  for (const att of Array.isArray(email?.attachments) ? email.attachments : []) {
    if (!att || !att.blobId || seen.has(att.blobId)) continue;
    const fname = String(att.name || '').trim();
    if (!fname || !detectMediaKind(fname)) continue;
    seen.add(att.blobId);
    out.push({ blobId: att.blobId, name: fname, type: String(att.type || 'application/octet-stream') });
  }
  return out;
}

export async function resolveFastmailMailbox(fetchImpl, apiUrl, token, accountId, mailbox, jmapOpts = {}) {
  if (!mailbox) return null;
  const mbResp = await jmapFetchJson(
    fetchImpl,
    apiUrl,
    token,
    { using: JMAP_USING, methodCalls: [['Mailbox/get', { accountId, properties: ['id', 'name', 'role'] }, 'mb0']] },
    jmapOpts,
  );
  const list = findMethodResponse(mbResp, 'Mailbox/get', 'mb0').list || [];
  const want = String(mailbox).trim().toLowerCase();
  const found = list.find(
    (m) =>
      String(m.name || '')
        .trim()
        .toLowerCase() === want ||
      String(m.role || '')
        .trim()
        .toLowerCase() === want,
  );
  if (!found) throw new Refusal('not_found', `Fastmail mailbox "${mailbox}" not found.`);
  return found.id;
}
