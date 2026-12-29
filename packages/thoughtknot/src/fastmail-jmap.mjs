// Low-level JMAP (RFC 8620/8621) HTTP transport and Tier 1 marker helpers for Fastmail intake.
import { detectMediaKind } from './intake-validate.mjs';
import { Refusal } from './schema.mjs';

export const DEFAULT_FASTMAIL_SESSION_URL = 'https://api.fastmail.com/jmap/session';
export const JMAP_USING = Object.freeze(['urn:ietf:params:jmap:core', 'urn:ietf:params:jmap:mail']);
const LOOPBACK_HOSTS = new Set(['127.0.0.1', 'localhost', '::1', '[::1]']);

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

export function assertAllowedJmapUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(rawUrl);
  } catch {
    throw new Refusal('network', `Invalid JMAP URL: ${String(rawUrl)}`);
  }
  const host = parsed.hostname.toLowerCase();
  const isLoopback = LOOPBACK_HOSTS.has(host);
  if (parsed.protocol !== 'https:' && !(parsed.protocol === 'http:' && isLoopback)) {
    throw new Refusal('network', `JMAP endpoint must use https:// (or loopback http:// for local tests): ${rawUrl}`);
  }
  return parsed.toString();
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

export async function jmapFetchJson(fetchImpl, url, token, body = null, { signal = null, timeoutMs = 15_000 } = {}) {
  const safeUrl = assertAllowedJmapUrl(url);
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

export async function jmapDownloadBlob(fetchImpl, url, token, maxBytes) {
  const safeUrl = assertAllowedJmapUrl(url);
  const res = await fetchImpl(safeUrl, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'error',
  });
  if (!res.ok) throw new Refusal('network', `JMAP blob download failed with HTTP ${res.status}.`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) {
    throw new Refusal('oversized', `Attachment size ${buf.length} exceeds limit ${maxBytes} bytes.`);
  }
  return buf;
}

export function findMethodResponse(resp, methodName, callId) {
  const list = Array.isArray(resp?.methodResponses) ? resp.methodResponses : [];
  const hit = list.find((entry) => Array.isArray(entry) && entry[0] === methodName && entry[2] === callId);
  if (!hit) throw new Refusal('network', `Missing JMAP response for ${methodName} (${callId}).`);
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
