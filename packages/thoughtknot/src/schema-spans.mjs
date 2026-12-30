// Span validation and display-property helpers re-exported by schema.mjs.
const SHA256_RE = /^[a-f0-9]{64}$/;

export function validateSpanWith(span, idx, { Refusal, isPlainObject, isSafeRelPath }) {
  const fail = (msg) => {
    throw new Refusal('schema', `spans[${idx}]${msg}`);
  };
  if (!isPlainObject(span)) fail(' must be an object.');
  if (typeof span.span_id !== 'string' || !span.span_id) fail('.span_id is required.');
  if (typeof span.source_file !== 'string' || !isSafeRelPath(span.source_file)) {
    fail('.source_file must be a safe relative path.');
  }
  if (span.type === 'text_block_range') {
    if (!Number.isInteger(span.start_line) || span.start_line < 1) fail('.start_line must be an integer >= 1.');
    if (!Number.isInteger(span.end_line) || span.end_line < span.start_line) fail('.end_line must be >= start_line.');
    if (span.page !== undefined && (!Number.isInteger(span.page) || span.page < 1)) {
      fail('.page must be an integer >= 1.');
    }
    if (span.excerpt_sha256 !== undefined && !SHA256_RE.test(String(span.excerpt_sha256))) {
      fail('.excerpt_sha256 must be 64 lowercase hex chars.');
    }
    return;
  }
  if (span.type === 'region_box') {
    if (!isPlainObject(span.box)) fail('.box is required.');
    const { x, y, w, h, unit = 'px' } = span.box;
    if (![x, y, w, h].every((n) => typeof n === 'number' && Number.isFinite(n)) || w <= 0 || h <= 0) {
      fail('.box needs finite x, y and positive w, h.');
    }
    if (!['px', 'norm', 'pct'].includes(unit)) fail('.box.unit must be px, norm, or pct.');
    if (span.page !== undefined && (!Number.isInteger(span.page) || span.page < 1)) {
      fail('.page must be an integer >= 1.');
    }
    return;
  }
  if (span.type === 'card_block') {
    if (typeof span.block_id !== 'string' || !span.block_id) fail('.block_id is required for card_block spans.');
    return;
  }
  if (span.type === 'media_time') {
    if (!Number.isInteger(span.start_ms) || span.start_ms < 0) fail('.start_ms must be an integer >= 0.');
    if (span.end_ms !== undefined && (!Number.isInteger(span.end_ms) || span.end_ms < span.start_ms)) {
      fail('.end_ms must be an integer >= start_ms.');
    }
    return;
  }
  fail(`.type is not supported: ${String(span.type)}`);
}
