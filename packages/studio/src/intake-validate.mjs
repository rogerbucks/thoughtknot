// Inbox file validation, magic-byte checks, frontmatter zone-mismatch detection, and file helpers.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { tierForZone } from './schema.mjs';

export const DEFAULT_MAX_FILE_BYTES = 25 * 1024 * 1024;
export const DEFAULT_TOPIC = 'inbox';
export const DEFAULT_COLLECTION = 'items';
export const INTAKE_COLLECTIONS = new Set(['items', 'entities']);

const HIDDEN_CHAR_RE = /[\u{E0000}-\u{E007F}\u{202A}-\u{202E}\u{2066}-\u{2069}\u{E0100}-\u{E01EF}]/u;
const PNG_SIG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const UTF8_FATAL = new TextDecoder('utf-8', { fatal: true });
const IGNORED_SUFFIXES = ['.tmp', '.part', '.swp', '.crdownload'];

const PRIVATE_CLASS_MARKERS = new Set([
  'private', 'tier1', 'tier1_private', 'confidential', 'secret', 'restricted', 'personal', 'internal',
]);
const RESEARCH_CLASS_MARKERS = new Set(['public', 'research', 'tier2', 'tier2_research']);

export const SUPPORTED_EXTENSIONS = Object.freeze({
  '.png': { kind: 'image', mime: 'image/png' },
  '.jpg': { kind: 'image', mime: 'image/jpeg' },
  '.jpeg': { kind: 'image', mime: 'image/jpeg' },
  '.webp': { kind: 'image', mime: 'image/webp' },
  '.svg': { kind: 'image', mime: 'image/svg+xml' },
  '.md': { kind: 'note', mime: 'text/markdown' },
  '.txt': { kind: 'note', mime: 'text/plain' },
  '.pdf': { kind: 'pdf', mime: 'application/pdf' },
  '.m4a': { kind: 'audio', mime: 'audio/mp4' },
  '.wav': { kind: 'audio', mime: 'audio/wav' },
  '.mp3': { kind: 'audio', mime: 'audio/mpeg' },
  '.ogg': { kind: 'audio', mime: 'audio/ogg' },
  '.opus': { kind: 'audio', mime: 'audio/opus' },
});

export function ensureDir(dirPath, mode) {
  fs.mkdirSync(dirPath, { recursive: true, mode });
  if (mode === 0o700) fs.chmodSync(dirPath, 0o700);
}

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function slugifyStem(filename) {
  const ext = path.extname(filename);
  const base = path.basename(filename, ext).toLowerCase();
  const slug = base.replace(/[^a-z0-9._-]+/g, '-').replace(/[-._]{2,}/g, '-').replace(/^[-._]+|[-._]+$/g, '');
  return (slug || 'file').slice(0, 48);
}

export function atomicWriteBuffer(filePath, buf, mode) {
  ensureDir(path.dirname(filePath), mode === 0o600 ? 0o700 : 0o755);
  const tmp = `${filePath}.tmp-${process.pid}-${crypto.randomBytes(6).toString('hex')}`;
  fs.writeFileSync(tmp, buf, { mode });
  fs.renameSync(tmp, filePath);
}

export function atomicWriteJson(filePath, data, mode) {
  atomicWriteBuffer(filePath, Buffer.from(JSON.stringify(data, null, 2) + '\n', 'utf8'), mode);
}

export function shouldSkipEntry(name) {
  if (name.startsWith('.') || name.startsWith('_')) return true;
  const lower = name.toLowerCase();
  return IGNORED_SUFFIXES.some((suffix) => lower.endsWith(suffix));
}

export function uniqueDestPath(dir, filename) {
  const parsed = path.parse(filename);
  let candidate = path.join(dir, filename);
  let n = 1;
  while (fs.existsSync(candidate)) {
    candidate = path.join(dir, `${parsed.name}-${n}${parsed.ext}`);
    n += 1;
  }
  return candidate;
}

export function detectMediaKind(filename) {
  const ext = path.extname(String(filename || '')).toLowerCase();
  return Object.prototype.hasOwnProperty.call(SUPPORTED_EXTENSIONS, ext)
    ? { ext, ...SUPPORTED_EXTENSIONS[ext] }
    : null;
}

function decodeStrictUtf8(buf) {
  try {
    return UTF8_FATAL.decode(buf);
  } catch {
    return null;
  }
}

function hasValidMagic(ext, buf) {
  switch (ext) {
    case '.png':
      return buf.length >= 8 && buf.subarray(0, 8).equals(PNG_SIG);
    case '.jpg':
    case '.jpeg':
      return buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    case '.webp':
      return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WEBP';
    case '.svg': {
      const text = decodeStrictUtf8(buf);
      return text !== null && /<svg[\s>]/i.test(text) && !/<script\b/i.test(text);
    }
    case '.pdf':
      return buf.length >= 5 && buf.toString('ascii', 0, 5) === '%PDF-';
    case '.wav':
      return buf.length >= 12 && buf.toString('ascii', 0, 4) === 'RIFF' && buf.toString('ascii', 8, 12) === 'WAVE';
    case '.mp3':
      return buf.length >= 3 && (buf.toString('ascii', 0, 3) === 'ID3' || (buf[0] === 0xff && (buf[1] & 0xe0) === 0xe0));
    case '.ogg':
    case '.opus':
      return buf.length >= 4 && buf.toString('ascii', 0, 4) === 'OggS';
    case '.m4a':
      return buf.length >= 12 && buf.toString('ascii', 4, 8) === 'ftyp';
    default:
      return false;
  }
}

function parseFrontmatterEntries(text) {
  const cleaned = String(text || '').replace(/^\uFEFF/, '');
  const match = /^---\r?\n([\s\S]*?)\r?\n---(?:\r?\n|$)/.exec(cleaned);
  if (!match) return [];
  const entries = [];
  for (const rawLine of match[1].split(/\r?\n/)) {
    const kv = /^([A-Za-z0-9_-]+)\s*:\s*(.+?)\s*$/.exec(rawLine);
    if (!kv) continue;
    const key = kv[1].toLowerCase();
    const val = kv[2].replace(/\s+#.*$/, '').replace(/^["']|["']$/g, '').trim().toLowerCase();
    entries.push([key, val]);
  }
  return entries;
}

function detectZoneMismatch(text, zone) {
  const classKey = 'class' + 'ification';
  for (const [key, val] of parseFrontmatterEntries(text)) {
    if (zone === 'research') {
      if ((key === 'privacy_tier' && val === 'tier1_private') || ((key === 'zone' || key === 'tk_zone') && val === 'private')) {
        return `Frontmatter declares ${key}=${val} inside research zone.`;
      }
      if (key === classKey && PRIVATE_CLASS_MARKERS.has(val)) {
        return `Frontmatter marks note "${val}", which cannot enter research zone.`;
      }
    } else if (zone === 'private') {
      if ((key === 'privacy_tier' && val === 'tier2_research') || ((key === 'zone' || key === 'tk_zone') && val === 'research')) {
        return `Frontmatter declares ${key}=${val} inside private zone.`;
      }
      if (key === classKey && RESEARCH_CLASS_MARKERS.has(val)) {
        return `Frontmatter marks note "${val}", which mismatches private zone.`;
      }
    }
  }
  return null;
}

export function validateInboxFile(filePath, { zone, maxBytes = DEFAULT_MAX_FILE_BYTES } = {}) {
  tierForZone(zone);
  const filename = path.basename(filePath);
  if (!filename || filename.includes('\0') || filename.includes('/') || filename.includes('\\')) {
    return { ok: false, reason: 'invalid_filename', detail: 'Filename contains disallowed characters.', sizeBytes: 0, sha256: null };
  }
  const stat = fs.lstatSync(filePath);
  if (stat.isSymbolicLink()) return { ok: false, reason: 'symlink_refused', detail: 'Symbolic links in inbox are refused.', sizeBytes: stat.size, sha256: null };
  if (!stat.isFile()) return { ok: false, reason: 'invalid_content', detail: 'Entry is not a regular file.', sizeBytes: stat.size, sha256: null };
  if (stat.size === 0) return { ok: false, reason: 'empty_file', detail: 'File is empty (0 bytes).', sizeBytes: 0, sha256: null };
  if (stat.size > maxBytes) {
    return { ok: false, reason: 'oversized', detail: `File size ${stat.size} bytes exceeds limit ${maxBytes} bytes.`, sizeBytes: stat.size, sha256: null };
  }
  const meta = detectMediaKind(filename);
  if (!meta) {
    return { ok: false, reason: 'unsupported_type', detail: `Unsupported file extension "${path.extname(filename) || '(none)'}".`, sizeBytes: stat.size, sha256: null };
  }
  const buf = fs.readFileSync(filePath);
  const sha256 = sha256Hex(buf);
  if (meta.kind === 'note') {
    if (buf.subarray(0, 8000).includes(0)) return { ok: false, reason: 'invalid_content', detail: 'Text note contains binary NUL bytes.', sizeBytes: stat.size, sha256 };
    const text = decodeStrictUtf8(buf);
    if (text === null) return { ok: false, reason: 'invalid_content', detail: 'Text note is not valid UTF-8.', sizeBytes: stat.size, sha256 };
    if (HIDDEN_CHAR_RE.test(text)) return { ok: false, reason: 'hidden_unicode_chars', detail: 'Text note contains disallowed hidden Unicode characters.', sizeBytes: stat.size, sha256 };
    const mismatch = detectZoneMismatch(text, zone);
    if (mismatch) return { ok: false, reason: 'zone_mismatch', detail: mismatch, sizeBytes: stat.size, sha256 };
    return { ok: true, meta, buf, text, sha256, sizeBytes: stat.size };
  }
  if (!hasValidMagic(meta.ext, buf)) {
    return { ok: false, reason: 'invalid_content', detail: `File content does not match expected ${meta.ext} signature.`, sizeBytes: stat.size, sha256 };
  }
  if (meta.ext === '.svg' && HIDDEN_CHAR_RE.test(decodeStrictUtf8(buf) || '')) {
    return { ok: false, reason: 'hidden_unicode_chars', detail: 'SVG contains disallowed hidden Unicode characters.', sizeBytes: stat.size, sha256 };
  }
  return { ok: true, meta, buf, text: null, sha256, sizeBytes: stat.size };
}
