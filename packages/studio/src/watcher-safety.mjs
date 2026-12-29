// Deterministic Clean-Room safety gate, SSRF guard, and zero-dependency feed parsers for Watchers.
// Refuses non-HTTPS, loopback/private IPs, redirects, XML XXE/DTDs, hidden Unicode, and prompt injection.
import { Refusal, isPlainObject } from './schema.mjs';

export const DEFAULT_MAX_FEED_BYTES = 5 * 1024 * 1024;
export const DEFAULT_FETCH_TIMEOUT_MS = 20_000;
export const DEFAULT_MAX_ITEMS = 25;

const HIDDEN_CHAR_RE = /[\u{E0000}-\u{E007F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{E0100}-\u{E01EF}]/u;
const CVE_RE = /\bCVE-\d{4}-\d{4,7}\b/gi;
const XML_ENTITY_ATTACK_RE = /<!(?:DOCTYPE|ENTITY)\b/i;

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

const NAMED_XML_ENTITIES = Object.freeze({
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
});

function decodeXmlEntities(text) {
  return String(text || '').replace(/&(amp|lt|gt|quot|apos|nbsp|#(\d+)|#x([0-9a-f]+));/gi, (match, body, dec, hex) => {
    if (dec !== undefined) {
      const code = Number(dec);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    if (hex !== undefined) {
      const code = Number.parseInt(hex, 16);
      return code >= 32 && code <= 0x10ffff ? String.fromCodePoint(code) : ' ';
    }
    return NAMED_XML_ENTITIES[body.toLowerCase()] ?? match;
  });
}

function stripRawElementBlocks(html, tagName) {
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}`;
  const lower = html.toLowerCase();
  let start = 0;
  let result = '';
  while (start < html.length) {
    const openIdx = lower.indexOf(openToken, start);
    if (openIdx === -1) {
      result += html.slice(start);
      break;
    }
    const afterOpen = openIdx + openToken.length;
    const nextChar = html[afterOpen] || '';
    if (nextChar && !/[\s/>]/.test(nextChar)) {
      result += html.slice(start, afterOpen);
      start = afterOpen;
      continue;
    }
    result += html.slice(start, openIdx) + ' ';
    const openEnd = html.indexOf('>', afterOpen);
    if (openEnd === -1) break;
    let searchFrom = openEnd + 1;
    let closedAt = -1;
    while (searchFrom < html.length) {
      const closeIdx = lower.indexOf(closeToken, searchFrom);
      if (closeIdx === -1) break;
      const afterClose = closeIdx + closeToken.length;
      const closeNext = html[afterClose] || '';
      if (!closeNext || /[\s/>]/.test(closeNext)) {
        const closeEnd = html.indexOf('>', afterClose);
        closedAt = closeEnd === -1 ? html.length : closeEnd + 1;
        break;
      }
      searchFrom = afterClose;
    }
    if (closedAt === -1) break;
    start = closedAt;
  }
  return result;
}

function stripHtmlComments(html) {
  let out = '';
  let start = 0;
  while (start < html.length) {
    const openIdx = html.indexOf('<!--', start);
    if (openIdx === -1) {
      out += html.slice(start);
      break;
    }
    out += html.slice(start, openIdx) + ' ';
    const closeIdx = html.indexOf('-->', openIdx + 4);
    if (closeIdx === -1) break;
    start = closeIdx + 3;
  }
  return out;
}

export function stripHtmlToPlainText(raw) {
  let out = String(raw || '');
  out = out.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1');
  out = stripRawElementBlocks(out, 'script');
  out = stripRawElementBlocks(out, 'style');
  out = stripHtmlComments(out);
  out = out.replace(/<[^>]+>/g, ' ');
  out = decodeXmlEntities(out);
  return out.replace(/\s+/g, ' ').trim();
}

export function extractCveIds(text) {
  const matches = String(text || '').match(CVE_RE) || [];
  return [...new Set(matches.map((m) => m.toUpperCase()))];
}

function normalisePublishedDate(raw) {
  const s = String(raw || '').trim();
  if (!s) return new Date().toISOString().slice(0, 10);
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) return s.slice(0, 10);
  const ms = Date.parse(s);
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : new Date().toISOString().slice(0, 10);
}

function extractXmlTag(block, tagName) {
  const re = new RegExp(`<${tagName}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tagName}\\s*>`, 'i');
  const m = re.exec(block);
  return m ? m[1] : '';
}

function extractAtomLink(block) {
  const m = /<link\b[^>]*href=["']([^"']+)["'][^>]*\/?>/i.exec(block);
  return m ? decodeXmlEntities(m[1]).trim() : '';
}

function parseCisaKev(text, maxItems) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Refusal('schema', 'CISA KEV feed payload is not valid JSON.');
  }
  const vulns = Array.isArray(parsed?.vulnerabilities) ? parsed.vulnerabilities : [];
  return vulns.slice(0, maxItems).map((v) => {
    const cve = String(v?.cveID || '').trim();
    const vendor = String(v?.vendorProject || '').trim();
    const product = String(v?.product || '').trim();
    const title = [cve, vendor, product, v?.vulnerabilityName].filter(Boolean).join(' — ');
    const ransomware = String(v?.knownRansomwareCampaignUse || '').toLowerCase() === 'known';
    const summary = [
      String(v?.shortDescription || '').trim(),
      v?.requiredAction ? `Required action: ${String(v.requiredAction).trim()}` : '',
      v?.dueDate ? `Due date: ${String(v.dueDate).trim()}` : '',
      ransomware ? 'Known ransomware campaign use.' : '',
    ]
      .filter(Boolean)
      .join(' ');
    const firstUrl = String(v?.notes || '')
      .split(/[;\s]+/)
      .find((u) => u.startsWith('https://'));
    return {
      external_id: cve || `${vendor}:${product}:${v?.dateAdded || ''}`,
      title: stripHtmlToPlainText(title),
      summary: stripHtmlToPlainText(summary),
      body: stripHtmlToPlainText(summary),
      published_date: normalisePublishedDate(v?.dateAdded),
      due_date: v?.dueDate ? normalisePublishedDate(v.dueDate) : null,
      source_url: firstUrl || 'https://www.cisa.gov/known-exploited-vulnerabilities-catalog',
      issuer: 'CISA KEV',
      vendor,
      product,
      cve_ids: extractCveIds(`${cve} ${summary}`),
      exploited: true,
      severity: ransomware ? 'critical' : 'high',
    };
  });
}

function parseJsonFeed(text, maxItems, fallbackUrl) {
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Refusal('schema', 'JSON feed payload is not valid JSON.');
  }
  const rows = Array.isArray(parsed?.items)
    ? parsed.items
    : Array.isArray(parsed?.entries)
      ? parsed.entries
      : Array.isArray(parsed)
        ? parsed
        : [];
  const issuer = stripHtmlToPlainText(parsed?.title || 'JSON Feed');
  return rows.slice(0, maxItems).map((row, idx) => {
    const title = stripHtmlToPlainText(row?.title || row?.name || `Item ${idx + 1}`);
    const body = stripHtmlToPlainText(row?.content_text || row?.content_html || row?.summary || row?.description || '');
    return {
      external_id: String(row?.id || row?.url || `json-${idx + 1}`).trim(),
      title,
      summary: body.slice(0, 600),
      body,
      published_date: normalisePublishedDate(row?.date_published || row?.date_modified || row?.published),
      due_date: null,
      source_url: String(row?.url || row?.external_url || fallbackUrl || '').trim(),
      issuer: stripHtmlToPlainText(row?.author?.name || issuer),
      vendor: String(row?.vendor || '').trim(),
      product: String(row?.product || '').trim(),
      cve_ids: extractCveIds(`${title} ${body}`),
      exploited: Boolean(row?.exploited),
      severity: String(row?.severity || '').toLowerCase(),
    };
  });
}

function parseRssOrAtom(text, adapter, maxItems, fallbackUrl) {
  if (XML_ENTITY_ATTACK_RE.test(text)) {
    throw new Refusal('security', 'Refused XML feed containing DOCTYPE or ENTITY declarations.');
  }
  const isAtom = adapter === 'atom' || (/<feed\b/i.test(text) && !/<rss\b/i.test(text));
  const tag = isAtom ? 'entry' : 'item';
  const blockRe = new RegExp(`<${tag}\\b[^>]*>([\\s\\S]*?)<\\/${tag}\\s*>`, 'gi');
  const feedIssuer = stripHtmlToPlainText(
    extractXmlTag(text.slice(0, 4000), 'title') || (isAtom ? 'Atom Feed' : 'RSS Feed'),
  );
  const items = [];
  let match;
  while ((match = blockRe.exec(text)) !== null && items.length < maxItems) {
    const blk = match[1];
    const title = stripHtmlToPlainText(extractXmlTag(blk, 'title') || `Alert ${items.length + 1}`);
    const link = isAtom
      ? extractAtomLink(blk) || stripHtmlToPlainText(extractXmlTag(blk, 'id'))
      : stripHtmlToPlainText(extractXmlTag(blk, 'link'));
    const guid = stripHtmlToPlainText(extractXmlTag(blk, isAtom ? 'id' : 'guid')) || link || title;
    const rawDesc =
      extractXmlTag(blk, isAtom ? 'content' : 'content:encoded') ||
      extractXmlTag(blk, isAtom ? 'summary' : 'description');
    const body = stripHtmlToPlainText(rawDesc);
    const pub = extractXmlTag(blk, isAtom ? 'updated' : 'pubDate') || extractXmlTag(blk, 'published');
    items.push({
      external_id: guid,
      title,
      summary: body.slice(0, 600),
      body,
      published_date: normalisePublishedDate(pub),
      due_date: null,
      source_url: link || fallbackUrl || '',
      issuer: feedIssuer,
      vendor: '',
      product: '',
      cve_ids: extractCveIds(`${title} ${body}`),
      exploited: /\b(?:actively exploited|in the wild|known exploited|zero-day|0-day)\b/i.test(`${title} ${body}`),
      severity: '',
    });
  }
  return items;
}

export function parseFeedPayload({ adapter = 'rss', text = '', url = '', maxItems = DEFAULT_MAX_ITEMS } = {}) {
  const limit = Math.max(1, Math.min(Number(maxItems) || DEFAULT_MAX_ITEMS, 100));
  const raw = String(text || '');
  if (!raw.trim()) return [];
  if (adapter === 'cisa_kev') return parseCisaKev(raw, limit);
  if (adapter === 'json_feed') return parseJsonFeed(raw, limit, url);
  if (adapter === 'rss' || adapter === 'atom') return parseRssOrAtom(raw, adapter, limit, url);
  throw new Refusal('schema', `Unsupported feed adapter: ${String(adapter)}`);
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
