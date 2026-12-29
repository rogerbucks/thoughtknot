// Zero-dependency deterministic PDF text stream extractor (raw + FlateDecode) for ThoughtKnot Studio.
import zlib from 'node:zlib';

const MAX_INFLATE_BYTES = 4 * 1024 * 1024;
const MAX_PDF_STREAMS = 400;

function unescapePdfLiteral(raw) {
  const map = { n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '(': '(', ')': ')', '\\': '\\' };
  let out = '';
  for (let i = 0; i < raw.length; i += 1) {
    if (raw[i] !== '\\') {
      out += raw[i];
      continue;
    }
    const next = raw[++i];
    if (next === undefined) break;
    if (map[next]) out += map[next];
    else if (next === '\r' || next === '\n') {
      if (next === '\r' && raw[i + 1] === '\n') i += 1;
    } else if (next >= '0' && next <= '7') {
      let oct = next;
      if (raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
      if (raw[i + 1] >= '0' && raw[i + 1] <= '7') oct += raw[++i];
      out += String.fromCharCode(parseInt(oct, 8) & 0xff);
    } else out += next;
  }
  return out;
}

function decodePdfHex(hex) {
  const clean = hex.replace(/\s+/g, '');
  if (!clean) return '';
  const padded = clean.length % 2 === 1 ? `${clean}0` : clean;
  const bytes = Buffer.from(padded, 'hex');
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let s = '';
    for (let i = 2; i + 1 < bytes.length; i += 2) s += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    return s;
  }
  return bytes.toString('latin1');
}

function extractTextFromPdfStream(streamText) {
  const lines = [];
  const btRe = /\bBT\b([\s\S]*?)\bET\b/g;
  let match;
  while ((match = btRe.exec(streamText)) !== null) {
    const block = match[1];
    const parts = [];
    let i = 0;
    while (i < block.length) {
      const ch = block[i];
      if (ch === '(') {
        let depth = 1;
        let j = i + 1;
        while (j < block.length && depth > 0) {
          if (block[j] === '\\') j += 2;
          else if (block[j] === '(') {
            depth += 1;
            j += 1;
          } else if (block[j] === ')') {
            depth -= 1;
            j += 1;
          } else j += 1;
        }
        parts.push(unescapePdfLiteral(block.slice(i + 1, j - 1)));
        i = j;
      } else if (ch === '<' && block[i + 1] !== '<') {
        const end = block.indexOf('>', i + 1);
        if (end < 0) break;
        const hex = block.slice(i + 1, end);
        if (/^[0-9A-Fa-f\s]+$/.test(hex)) parts.push(decodePdfHex(hex));
        i = end + 1;
      } else if (ch === 'T' && (block[i + 1] === '*' || block[i + 1] === 'd' || block[i + 1] === 'D')) {
        parts.push('\n');
        i += 2;
      } else {
        i += 1;
      }
    }
    const joined = parts
      .join('')
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    if (joined) lines.push(joined);
  }
  return lines.join('\n').trim();
}

function inflatePdfBytes(raw) {
  try {
    return zlib.inflateSync(raw, { maxOutputLength: MAX_INFLATE_BYTES });
  } catch {
    try {
      return zlib.inflateRawSync(raw, { maxOutputLength: MAX_INFLATE_BYTES });
    } catch {
      return null;
    }
  }
}

export function extractPdfPages(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 5 || buf.toString('ascii', 0, 5) !== '%PDF-') {
    return { valid: false, pages: [] };
  }
  const latin = buf.toString('latin1');
  const pages = [];
  let cursor = 0;
  let streamCount = 0;

  while (cursor < latin.length && streamCount < MAX_PDF_STREAMS) {
    const startIdx = latin.indexOf('stream', cursor);
    if (startIdx < 0) break;
    const prev = startIdx > 0 ? latin[startIdx - 1] : '\n';
    if (/[A-Za-z0-9]/.test(prev)) {
      cursor = startIdx + 6;
      continue;
    }
    let dataStart = startIdx + 6;
    if (latin[dataStart] === '\r' && latin[dataStart + 1] === '\n') dataStart += 2;
    else if (latin[dataStart] === '\n' || latin[dataStart] === '\r') dataStart += 1;
    else {
      cursor = startIdx + 6;
      continue;
    }
    const endIdx = latin.indexOf('endstream', dataStart);
    if (endIdx < 0) break;
    streamCount += 1;

    const dictWindow = latin.slice(Math.max(0, startIdx - 400), startIdx);
    const isFlate = /\/FlateDecode\b/.test(dictWindow);
    const rawSlice = buf.subarray(dataStart, endIdx);
    const decodedBuf = isFlate ? inflatePdfBytes(rawSlice) : rawSlice;
    if (decodedBuf) {
      const text = extractTextFromPdfStream(decodedBuf.toString('latin1'));
      if (text) pages.push({ page: pages.length + 1, text });
    }
    cursor = endIdx + 9;
  }
  return { valid: true, pages };
}
