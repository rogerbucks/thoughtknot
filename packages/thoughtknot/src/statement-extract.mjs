// Deterministic, zero-dependency text and metadata extractors for PDF, EML, and CSV statements.
// Runs before any AI step so numbers, dates, and page citations stay reproducible and verifiable.
import { extractPdfPages } from './pdf-extract.mjs';

const MAX_EXTRACTED_CHARS = 160_000;
const MAX_CSV_PREVIEW_ROWS = 250;

const REF_TYPE_PATTERNS = [
  [
    'bank_statement',
    /\b(bank statement|account statement|opening balance|closing balance|bsb|iban|statement period)\b/i,
  ],
  ['tax_statement', /\b(tax invoice|notice of assessment|tax statement|bas statement|ato|withholding|gst summary)\b/i],
  ['invoice', /\b(invoice\s*#|invoice number|amount due|total due|payable by|remittance)\b/i],
  ['quote', /\b(quotation|quote\s*#|estimate valid|proposed price|scope of works)\b/i],
  ['utility_statement', /\b(electricity|gas bill|water usage|kwh|supply charge|broadband|mobile plan)\b/i],
  ['insurance', /\b(policy schedule|certificate of insurance|premium|excess|sum insured|underwriter)\b/i],
  ['superannuation', /\b(superannuation|member statement|pension account|rollover|preservation age)\b/i],
];

const MONTHS = {
  jan: '01',
  feb: '02',
  mar: '03',
  apr: '04',
  may: '05',
  jun: '06',
  jul: '07',
  aug: '08',
  sep: '09',
  oct: '10',
  nov: '11',
  dec: '12',
};

function clampText(text, limit = MAX_EXTRACTED_CHARS) {
  const s = String(text || '').trim();
  return s.length > limit ? { text: s.slice(0, limit), truncated: true } : { text: s, truncated: false };
}

export function extractPdfText(buf, { filename = '' } = {}) {
  const { valid, pages } = extractPdfPages(buf);
  if (!valid) return { ok: false, scanned: false, pages: [], fullText: '', truncated: false, metadata: {} };
  if (pages.length === 0) {
    return {
      ok: false,
      scanned: true,
      pages: [],
      fullText: '',
      truncated: false,
      metadata: inferStatementMetadata('', filename, 'pdf_document'),
    };
  }
  const combined = pages.map((p) => `--- Page ${p.page} ---\n${p.text}`).join('\n\n');
  const clamped = clampText(combined);
  const metadata = inferStatementMetadata(clamped.text, filename, 'pdf_document');
  metadata.page_count = pages.length;
  return { ok: true, scanned: false, pages, fullText: clamped.text, truncated: clamped.truncated, metadata };
}

function decodeQuotedPrintable(input) {
  const unfolded = String(input || '').replace(/=\r?\n/g, '');
  const bytes = [];
  for (let i = 0; i < unfolded.length; i += 1) {
    if (unfolded[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(unfolded.slice(i + 1, i + 3))) {
      bytes.push(parseInt(unfolded.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      bytes.push(unfolded.charCodeAt(i) & 0xff);
    }
  }
  return Buffer.from(bytes).toString('utf8');
}

function decodeMimeWord(value) {
  return String(value || '').replace(/=\?([^?]+)\?([BQ])\?([^?]+)\?=/gi, (_m, _cs, enc, data) => {
    try {
      if (enc.toUpperCase() === 'B') return Buffer.from(data, 'base64').toString('utf8');
      return decodeQuotedPrintable(data.replace(/_/g, ' '));
    } catch {
      return data;
    }
  });
}

function parseMimeHeaders(headerBlock) {
  const headers = {};
  const unfolded = String(headerBlock || '').replace(/\r?\n[ \t]+/g, ' ');
  for (const line of unfolded.split(/\r?\n/)) {
    const idx = line.indexOf(':');
    if (idx <= 0) continue;
    const key = line.slice(0, idx).trim().toLowerCase();
    const val = decodeMimeWord(line.slice(idx + 1).trim());
    if (!headers[key]) headers[key] = val;
  }
  return headers;
}

function decodeMimeBody(rawBody, encoding) {
  const enc = String(encoding || '')
    .trim()
    .toLowerCase();
  if (enc === 'base64') {
    try {
      return Buffer.from(rawBody.replace(/\s+/g, ''), 'base64').toString('utf8');
    } catch {
      return rawBody;
    }
  }
  if (enc === 'quoted-printable') return decodeQuotedPrintable(rawBody);
  return rawBody;
}

const BLOCK_CLOSE_TAGS = new Set(['p', 'div', 'tr', 'li', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6']);

function stripBasicHtml(html) {
  const src = String(html || '');
  const out = [];
  let i = 0;
  let skipUntilTag = null;
  while (i < src.length) {
    if (src[i] === '<') {
      const close = src.indexOf('>', i + 1);
      if (close < 0) break;
      const rawTag = src.slice(i + 1, close).trim();
      const lower = rawTag.toLowerCase();
      const isClosing = lower.startsWith('/');
      const tagName = (isClosing ? lower.slice(1) : lower).split(/[\s/>]/)[0];
      if (skipUntilTag) {
        if (isClosing && tagName === skipUntilTag) skipUntilTag = null;
      } else if (!isClosing && (tagName === 'script' || tagName === 'style')) {
        skipUntilTag = tagName;
      } else if (tagName === 'br' || (isClosing && BLOCK_CLOSE_TAGS.has(tagName))) {
        out.push('\n');
      } else {
        out.push(' ');
      }
      i = close + 1;
      continue;
    }
    if (!skipUntilTag) out.push(src[i]);
    i += 1;
  }
  return out
    .join('')
    .replace(/[ \t]+/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

function parseMultipartEmail(rawBody, boundary) {
  const plainParts = [];
  const htmlParts = [];
  const attachments = [];
  const sections = rawBody.split(`--${boundary}`);
  for (let i = 1; i < sections.length; i += 1) {
    const part = sections[i];
    if (part.startsWith('--')) break;
    const pSplit = /\r?\n\r?\n/.exec(part);
    if (!pSplit) continue;
    const pHeaders = parseMimeHeaders(part.slice(0, pSplit.index).replace(/^\r?\n/, ''));
    const pBody = part.slice(pSplit.index + pSplit[0].length).replace(/\r?\n$/, '');
    const disp = pHeaders['content-disposition'] || '';
    const pct = (pHeaders['content-type'] || 'text/plain').toLowerCase();
    const fnameMatch = /filename=(?:"([^"]+)"|([^\s;]+))/i.exec(disp) || /name=(?:"([^"]+)"|([^\s;]+))/i.exec(pct);
    if (fnameMatch || /attachment/i.test(disp)) {
      attachments.push({
        filename: fnameMatch ? fnameMatch[1] || fnameMatch[2] : 'attachment',
        mime: pct.split(';')[0].trim(),
      });
    } else if (pct.startsWith('text/plain')) {
      plainParts.push(decodeMimeBody(pBody, pHeaders['content-transfer-encoding']).trim());
    } else if (pct.startsWith('text/html')) {
      htmlParts.push(stripBasicHtml(decodeMimeBody(pBody, pHeaders['content-transfer-encoding'])));
    }
  }
  return { plainParts, htmlParts, attachments };
}

export function extractEmailEml(rawText, { filename = '' } = {}) {
  const text = String(rawText || '').replace(/^\uFEFF/, '');
  const split = /\r?\n\r?\n/.exec(text);
  const headers = parseMimeHeaders(split ? text.slice(0, split.index) : text);
  const rawBody = split ? text.slice(split.index + split[0].length) : '';
  const ct = headers['content-type'] || 'text/plain';
  const boundaryMatch = /boundary=(?:"([^"]+)"|([^\s;]+))/i.exec(ct);
  let plainParts = [];
  let htmlParts = [];
  let attachments = [];
  if (boundaryMatch) {
    ({ plainParts, htmlParts, attachments } = parseMultipartEmail(rawBody, boundaryMatch[1] || boundaryMatch[2]));
  } else {
    const decoded = decodeMimeBody(rawBody, headers['content-transfer-encoding']);
    if (/text\/html/i.test(ct)) htmlParts.push(stripBasicHtml(decoded));
    else plainParts.push(decoded.trim());
  }
  const body = (plainParts.length > 0 ? plainParts : htmlParts).join('\n\n').trim();
  const headerLines = [
    headers.subject ? `Subject: ${headers.subject}` : null,
    headers.from ? `From: ${headers.from}` : null,
    headers.to ? `To: ${headers.to}` : null,
    headers.date ? `Date: ${headers.date}` : null,
    headers['message-id'] ? `Message-ID: ${headers['message-id']}` : null,
  ].filter(Boolean);
  const combined = clampText([...headerLines, '', body].join('\n'));
  const baseMeta = inferStatementMetadata(combined.text, filename, 'email');
  const metadata = {
    ...baseMeta,
    channel: 'email',
    issuer: headers.from || baseMeta.issuer || null,
    subject: headers.subject || null,
    email_message_id: headers['message-id'] || null,
    doc_date: normaliseDateString(headers.date) || baseMeta.doc_date || null,
    attachments,
  };
  return { headers, bodyText: body, fullText: combined.text, truncated: combined.truncated, attachments, metadata };
}

function parseCsvLine(line) {
  const cells = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"' && line[i + 1] === '"') {
        cur += '"';
        i += 1;
      } else if (ch === '"') inQuotes = false;
      else cur += ch;
    } else if (ch === '"') inQuotes = true;
    else if (ch === ',') {
      cells.push(cur.trim());
      cur = '';
    } else cur += ch;
  }
  cells.push(cur.trim());
  return cells;
}

export function extractCsvStatement(rawText, { filename = '' } = {}) {
  const lines = String(rawText || '')
    .replace(/^\uFEFF/, '')
    .split(/\r?\n/)
    .filter((l) => l.trim().length > 0);
  if (lines.length === 0) {
    return { headers: [], rowCount: 0, fullText: '', truncated: false, metadata: { ref_type: 'statement' } };
  }
  const headers = parseCsvLine(lines[0]);
  const dates = [];
  const rows = [];
  for (let i = 1; i < lines.length; i += 1) {
    const row = parseCsvLine(lines[i]);
    rows.push(row);
    for (const cell of row) {
      const iso = normaliseDateString(cell);
      if (iso) {
        dates.push(iso);
        break;
      }
    }
  }
  dates.sort();
  const preview = [headers.join(' | '), ...rows.slice(0, MAX_CSV_PREVIEW_ROWS).map((r) => r.join(' | '))].join('\n');
  const clamped = clampText(preview);
  const baseMeta = inferStatementMetadata(`${filename}\n${clamped.text}`, filename, 'statement');
  const metadata = {
    ...baseMeta,
    ref_type: baseMeta.ref_type === 'statement' ? 'bank_statement' : baseMeta.ref_type,
    row_count: rows.length,
    columns: headers.slice(0, 24),
    period_start: dates[0] || null,
    period_end: dates[dates.length - 1] || null,
    doc_date: dates[dates.length - 1] || baseMeta.doc_date || null,
  };
  return { headers, rowCount: rows.length, fullText: clamped.text, truncated: clamped.truncated, metadata };
}

export function normaliseDateString(raw) {
  const s = String(raw || '').trim();
  if (!s) return null;
  const iso = /\b(20\d{2}|19\d{2})-(\d{2})-(\d{2})\b/.exec(s);
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`;
  const dmy = /\b(\d{1,2})\/(\d{1,2})\/(20\d{2}|19\d{2})\b/.exec(s);
  if (dmy) {
    const dd = dmy[1].padStart(2, '0');
    const mm = dmy[2].padStart(2, '0');
    if (Number(mm) >= 1 && Number(mm) <= 12 && Number(dd) >= 1 && Number(dd) <= 31) return `${dmy[3]}-${mm}-${dd}`;
  }
  const named = /\b(\d{1,2})\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\s+(20\d{2}|19\d{2})\b/i.exec(s);
  if (named) {
    const dd = named[1].padStart(2, '0');
    const mm = MONTHS[named[2].toLowerCase()];
    if (mm && Number(dd) >= 1 && Number(dd) <= 31) return `${named[3]}-${mm}-${dd}`;
  }
  const parsed = Date.parse(s);
  if (Number.isFinite(parsed) && s.length >= 8 && /[A-Za-z]{3}/.test(s)) {
    return new Date(parsed).toISOString().slice(0, 10);
  }
  return null;
}

export function inferStatementMetadata(text, filename = '', fallbackType = 'reference') {
  const hay = `${filename}\n${String(text || '').slice(0, 8000)}`;
  let refType = fallbackType;
  for (const [kind, re] of REF_TYPE_PATTERNS) {
    if (re.test(hay)) {
      refType = kind;
      break;
    }
  }
  const docDate = normaliseDateString(hay);
  const currencyMatch = /\b(AUD|USD|GBP|EUR|NZD)\b/.exec(hay);
  return { ref_type: refType, doc_date: docDate, currency: currencyMatch ? currencyMatch[1] : null };
}
