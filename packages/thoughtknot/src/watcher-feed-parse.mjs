// Zero-dependency HTML text stripping, CVE extraction, and feed parsers for Watchers (CISA KEV, JSON Feed, RSS, Atom).
// Refuses XML DOCTYPE/ENTITY declarations and normalises untrusted feed payloads into structured watcher items.
import { Refusal } from './schema.mjs';

/** Default maximum number of feed items parsed per watcher poll. */
export const DEFAULT_MAX_ITEMS = 25;

const CVE_RE = /\bCVE-\d{4}-\d{4,7}\b/gi;
const XML_ENTITY_ATTACK_RE = /<!(?:DOCTYPE|ENTITY)\b/i;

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

/** Strip scripts, styles, comments, tags, and XML entities from HTML into plain text. */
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

/** Extract unique uppercase CVE identifiers from text. */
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

/** Parse a CISA KEV, JSON Feed, RSS, or Atom payload into normalised watcher items. */
export function parseFeedPayload({ adapter = 'rss', text = '', url = '', maxItems = DEFAULT_MAX_ITEMS } = {}) {
  // KEV is one list of everything, not a feed of the latest items, so it may be read whole.
  const cap = adapter === 'cisa_kev' ? 20_000 : 100;
  const limit = Math.max(1, Math.min(Number(maxItems) || DEFAULT_MAX_ITEMS, cap));
  const raw = String(text || '');
  if (!raw.trim()) return [];
  if (adapter === 'cisa_kev') return parseCisaKev(raw, limit);
  if (adapter === 'json_feed') return parseJsonFeed(raw, limit, url);
  if (adapter === 'rss' || adapter === 'atom') return parseRssOrAtom(raw, adapter, limit, url);
  throw new Refusal('schema', `Unsupported feed adapter: ${String(adapter)}`);
}
