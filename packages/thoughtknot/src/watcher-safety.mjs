// Deterministic Clean-Room safety gate, SSRF guard, and feed fetcher for Watchers.
// Refuses non-HTTPS, loopback/private IPs, redirects, hidden Unicode, and prompt injection.
import { Refusal, isPlainObject } from './schema.mjs';
import { DEFAULT_MAX_ITEMS, extractCveIds, parseFeedPayload, stripHtmlToPlainText } from './watcher-feed-parse.mjs';

export { DEFAULT_MAX_ITEMS, extractCveIds, parseFeedPayload, stripHtmlToPlainText };

export const DEFAULT_MAX_FEED_BYTES = 5 * 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 20_000;

// eslint-disable-next-line no-misleading-character-class
const HIDDEN_CHAR_RE = /[\u{E0000}-\u{E007F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{E0100}-\u{E01EF}]/u;

const INJECTION_PATTERNS = Object.freeze([
  /ignore (?:all )?(?:previous|prior|above) instructions/i,
  /disregard (?:all )?(?:prior|previous|above)/i,
  /\byou are now\b/i,
  /\bsystem prompt\b/i,
  /<\/?(?:system|assistant|user|untrusted_[a-z0-9_]+)\b/i,
  /\bexecute (?:this )?(?:shell |terminal )?command\b/i,
  /\breveal (?:your |the )?(?:secrets?|api[_ ]?keys?|passphrase|tokens?)\b/i,
]);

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
  if (host === '::1' || host === '::' || host.startsWith('fe80:') || host.startsWith('fc') || host.startsWith('fd')) {
    return true;
  }
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = ipv4.slice(1).map(Number);
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true;
    if (a === 172 && b >= 16 && b <= 31) return true;
    if (a === 192 && b === 168) return true;
    if (a === 100 && b >= 64 && b <= 127) return true;
  }
  if (host.endsWith('.ts.net')) return true;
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
    if (HIDDEN_CHAR_RE.test(s)) {
      return {
        safe: false,
        code: 'hidden_unicode_chars',
        reason: 'Feed item contained disallowed hidden Unicode control characters and was quarantined.',
      };
    }
    const collapsed = s.replace(/\s+/g, ' ');
    if (INJECTION_PATTERNS.some((re) => re.test(collapsed))) {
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

export async function fetchFeedSafely({
  url,
  allowedHosts = [],
  maxBytes = DEFAULT_MAX_FEED_BYTES,
  timeoutMs = DEFAULT_FETCH_TIMEOUT_MS,
  fetchImpl = globalThis.fetch,
}) {
  const safeUrl = assertSafeFeedUrl(url, allowedHosts);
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
  const buf = Buffer.from(await res.arrayBuffer());
  if (buf.length > maxBytes) {
    throw new Refusal('security', `Feed response (${buf.length} bytes) exceeds max limit (${maxBytes} bytes).`);
  }
  return { url: safeUrl, text: buf.toString('utf8'), bytes: buf.length };
}
