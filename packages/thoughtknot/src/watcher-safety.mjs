// Deterministic Clean-Room safety gate, SSRF guard, and feed fetcher for Watchers.
// Refuses non-HTTPS, loopback/private IPs, redirects, hidden Unicode, and prompt injection.
import dns from 'node:dns/promises';
import { detectPromptInjection, hasDisallowedHiddenChars, streamReadWithLimit } from './core-security.mjs';
import { Refusal, isPlainObject } from './schema.mjs';
import { DEFAULT_MAX_ITEMS, extractCveIds, parseFeedPayload, stripHtmlToPlainText } from './watcher-feed-parse.mjs';

export { DEFAULT_MAX_ITEMS, extractCveIds, parseFeedPayload, stripHtmlToPlainText };

export const DEFAULT_MAX_FEED_BYTES = 5 * 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 20_000;

function isPrivateIpv4(host) {
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (!ipv4) return false;
  const [a, b, c] = ipv4.slice(1).map(Number);
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  return false;
}

function isMappedIpv4Private(host) {
  const dotted = /^::ffff:(\d{1,3}\.\d{1,3}\.\d{1,3}\.\d{1,3})$/.exec(host);
  if (dotted) return isPrivateIpv4(dotted[1]);
  const hex = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(host);
  if (hex) {
    const hi = parseInt(hex[1], 16);
    const lo = parseInt(hex[2], 16);
    const v4 = `${(hi >> 8) & 0xff}.${hi & 0xff}.${(lo >> 8) & 0xff}.${lo & 0xff}`;
    return isPrivateIpv4(v4);
  }
  return host.startsWith('::ffff:');
}

export function normaliseHost(host) {
  return String(host || '')
    .trim()
    .toLowerCase()
    .replace(/^\[|\]$/g, '')
    .replace(/\.$/, '');
}

export function isPrivateOrLoopbackHost(hostname) {
  const host = normaliseHost(hostname);
  if (!host) return true;
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.internal')) {
    return true;
  }
  // Only a number address has a colon. Without this check, a name such as feeds.example.org would count as one.
  if (!host.includes(':')) return isPrivateIpv4(host) || host.endsWith('.ts.net');
  if (
    host === '::1' ||
    host === '::' ||
    host.startsWith('fe80:') ||
    host.startsWith('fec') ||
    host.startsWith('fed') ||
    host.startsWith('fee') ||
    host.startsWith('fef') ||
    host.startsWith('fc') ||
    host.startsWith('fd') ||
    host.startsWith('ff') ||
    host.startsWith('100:') ||
    host.startsWith('2001:db8:') ||
    isMappedIpv4Private(host)
  ) {
    return true;
  }
  return false;
}

export function isAllowedHost(hostname, allowedHosts = []) {
  const host = normaliseHost(hostname);
  for (const raw of Array.isArray(allowedHosts) ? allowedHosts : []) {
    const allowed = normaliseHost(raw);
    if (!allowed) continue;
    if (host === allowed || host.endsWith(`.${allowed}`)) return true;
  }
  return false;
}

export function assertSafeFeedUrl(rawUrl, allowedHosts = []) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch {
    throw new Refusal('security', `Invalid feed URL: "${String(rawUrl || '')}".`);
  }
  if (parsed.protocol !== 'https:') {
    throw new Refusal('security', `Feed URL must use https:// (got "${parsed.protocol}").`);
  }
  if (parsed.username || parsed.password) {
    throw new Refusal('security', 'Feed URL must not embed credentials.');
  }
  if (isPrivateOrLoopbackHost(parsed.hostname)) {
    throw new Refusal('security', `Feed host "${parsed.hostname}" is a blocked local or private address.`);
  }
  if (!Array.isArray(allowedHosts) || allowedHosts.length === 0) {
    throw new Refusal('security', 'Watcher must declare at least one allowed_hosts entry.');
  }
  if (!isAllowedHost(parsed.hostname, allowedHosts)) {
    throw new Refusal('security', `Feed host "${parsed.hostname}" is not in watcher allowed_hosts.`);
  }
  return parsed.toString();
}

export function inspectUntrustedItem(item) {
  if (!isPlainObject(item)) {
    return { safe: false, code: 'invalid_item', reason: 'Captured feed item is not a structured object.' };
  }
  const fields = [item.title, item.summary, item.body, item.source_url, item.issuer, item.vendor, item.product];
  for (const val of fields) {
    const s = String(val || '');
    if (hasDisallowedHiddenChars(s)) {
      return {
        safe: false,
        code: 'hidden_unicode_chars',
        reason: 'Feed item contained disallowed hidden Unicode control characters and was quarantined.',
      };
    }
    if (detectPromptInjection(s)) {
      return {
        safe: false,
        code: 'prompt_injection_pattern',
        reason: 'Feed item matched a prompt-injection pattern and was quarantined.',
      };
    }
  }
  const rawLink = String(item.source_url || '').trim();
  const safeLink = rawLink.startsWith('https://') ? rawLink : '';
  return {
    safe: true,
    item: {
      ...item,
      title: String(item.title || '').slice(0, 300),
      summary: String(item.summary || '').slice(0, 1200),
      body: String(item.body || '').slice(0, 20_000),
      source_url: safeLink,
    },
  };
}

export async function assertSafeResolvedHost(hostname, { lookupImpl = dns.lookup, allowLoopbackForTest = false } = {}) {
  if (allowLoopbackForTest) return;
  const host = normaliseHost(hostname);
  const records = await lookupImpl(host, { all: true, verbatim: true });
  if (!Array.isArray(records) || records.length === 0) {
    throw new Refusal('security', `Feed host "${hostname}" failed DNS resolution.`);
  }
  for (const rec of records) {
    const addr = typeof rec === 'string' ? rec : rec?.address;
    if (!addr || isPrivateOrLoopbackHost(addr)) {
      throw new Refusal('security', `Feed host "${hostname}" resolved to blocked local or private address "${addr}".`);
    }
  }
}

export async function fetchFeedSafely({
  url,
  allowedHosts = [],
  maxBytes = DEFAULT_MAX_FEED_BYTES,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
  lookupImpl = undefined,
  allowLoopbackForTest = false,
}) {
  const safeUrl = assertSafeFeedUrl(url, allowedHosts);
  if (lookupImpl !== undefined || fetchImpl === globalThis.fetch) {
    await assertSafeResolvedHost(new URL(safeUrl).hostname, {
      lookupImpl: lookupImpl || dns.lookup,
      allowLoopbackForTest,
    });
  }
  const res = await fetchImpl(safeUrl, {
    method: 'GET',
    redirect: 'error',
    headers: {
      accept: 'application/json, application/rss+xml, application/atom+xml, application/xml, text/xml;q=0.9',
      'user-agent': 'ThoughtKnot-Watcher/1.0',
    },
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (!res.ok) {
    throw new Refusal('network', `Feed fetch failed with HTTP ${res.status} for ${safeUrl}.`);
  }
  let buf;
  try {
    buf = await streamReadWithLimit(res, maxBytes, 'Feed response');
  } catch (err) {
    if (err instanceof Refusal && err.code === 'oversized') {
      throw new Refusal('security', `Feed response exceeds max limit (${maxBytes} bytes).`);
    }
    throw err;
  }
  return { url: safeUrl, text: buf.toString('utf8'), bytes: buf.length };
}
