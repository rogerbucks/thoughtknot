// Strict validator for the Sovereign EA Open Entity & Connector Schema (v1).
// Zero external dependencies; enforces structural, path-safety, and privacy-zone invariants.

export const ENTITY_KINDS = new Set(['note', 'drawing', 'media', 'board', 'connector', 'goal']);
export const PRIVACY_TIERS = new Set(['tier1_private', 'tier2_research']);
export const CLASSIFICATION_STATUSES = new Set(['seed', 'active', 'paused', 'reference', 'archived']);
export const ROUTING_MODES = new Set(['auto_orthogonal', 'auto_curved', 'manual']);
export const BOX_UNITS = new Set(['px', 'norm']);

const TOP_LEVEL_REQUIRED = ['id', 'kind', 'title', 'control', 'classification', 'properties', 'representations'];
const CONTROL_KEYS = new Set(['privacy_tier', 'created_at', 'updated_at', 'source', 'sha256', 'version']);
const CONTROL_REQUIRED = ['privacy_tier', 'created_at', 'updated_at', 'version'];
const CLASSIFICATION_KEYS = new Set(['goal_ids', 'topics', 'status']);
const CLASSIFICATION_REQUIRED = ['goal_ids', 'topics', 'status'];
const STANDARD_REP_PATH_KEYS = ['canonical_file', 'svg_file', 'raster_preview', 'ocr_text_file', 'markdown_body'];
const TEXT_SPAN_KEYS = new Set(['span_id', 'type', 'source_file', 'start_line', 'end_line', 'label', 'excerpt_sha256']);
const REGION_SPAN_KEYS = new Set(['span_id', 'type', 'source_file', 'box', 'label', 'ocr_text']);
const BOX_KEYS = new Set(['x', 'y', 'w', 'h', 'unit']);
const CONNECTOR_KEYS = new Set([
  'from_ref',
  'to_ref',
  'relation_type',
  'label',
  'routing_mode',
  'promoted_note_file',
  'directed',
]);

const ID_RE = /^[a-z0-9][a-z0-9._-]*$/;
const SHA256_RE = /^[a-f0-9]{64}$/;
const ISO_DATETIME_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/;
const WINDOWS_DRIVE_RE = /^[A-Za-z]:/;

function isPlainObject(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

function isNonEmptyString(value) {
  return typeof value === 'string' && value.length > 0;
}

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function isUniqueStringArray(value) {
  if (!Array.isArray(value)) return false;
  const seen = new Set();
  for (const item of value) {
    if (typeof item !== 'string') return false;
    if (seen.has(item)) return false;
    seen.add(item);
  }
  return true;
}

function hasControlChars(str) {
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}

export function isSafeRelativePath(p) {
  if (typeof p !== 'string' || p.length === 0) return false;
  if (hasControlChars(p)) return false;
  if (p.startsWith('/') || p.includes('\\') || WINDOWS_DRIVE_RE.test(p)) return false;
  const segments = p.split('/');
  for (const seg of segments) {
    if (seg === '..' || seg === '.') return false;
  }
  return true;
}

function rejectUnknownKeys(obj, allowed, prefix, errors) {
  for (const key of Object.keys(obj)) {
    if (!allowed.has(key)) {
      errors.push(`${prefix}.${key}: unexpected property`);
    }
  }
}

function validateSpan(span, idx, errors) {
  const prefix = `spans[${idx}]`;
  if (!isPlainObject(span)) {
    errors.push(`${prefix}: must be an object`);
    return;
  }
  if (!isNonEmptyString(span.span_id)) {
    errors.push(`${prefix}.span_id: must be a non-empty string`);
  }
  if (!isSafeRelativePath(span.source_file)) {
    errors.push(`${prefix}.source_file: must be a safe relative path`);
  }
  if (span.type === 'text_block_range') {
    rejectUnknownKeys(span, TEXT_SPAN_KEYS, prefix, errors);
    const validStart = Number.isInteger(span.start_line) && span.start_line >= 1;
    const validEnd = Number.isInteger(span.end_line) && span.end_line >= 1;
    if (!validStart) errors.push(`${prefix}.start_line: must be an integer >= 1`);
    if (!validEnd) errors.push(`${prefix}.end_line: must be an integer >= 1`);
    if (validStart && validEnd && span.end_line < span.start_line) {
      errors.push(`${prefix}.end_line: must be >= start_line`);
    }
    if (span.label !== undefined && typeof span.label !== 'string') {
      errors.push(`${prefix}.label: must be a string`);
    }
    if (span.excerpt_sha256 !== undefined && (typeof span.excerpt_sha256 !== 'string' || !SHA256_RE.test(span.excerpt_sha256))) {
      errors.push(`${prefix}.excerpt_sha256: must be 64 lowercase hex characters`);
    }
    return;
  }
  if (span.type === 'region_box') {
    rejectUnknownKeys(span, REGION_SPAN_KEYS, prefix, errors);
    if (!isPlainObject(span.box)) {
      errors.push(`${prefix}.box: must be an object`);
    } else {
      rejectUnknownKeys(span.box, BOX_KEYS, `${prefix}.box`, errors);
      if (!isFiniteNumber(span.box.x)) errors.push(`${prefix}.box.x: must be a finite number`);
      if (!isFiniteNumber(span.box.y)) errors.push(`${prefix}.box.y: must be a finite number`);
      if (!isFiniteNumber(span.box.w) || span.box.w <= 0) errors.push(`${prefix}.box.w: must be a number > 0`);
      if (!isFiniteNumber(span.box.h) || span.box.h <= 0) errors.push(`${prefix}.box.h: must be a number > 0`);
      if (span.box.unit !== undefined && !BOX_UNITS.has(span.box.unit)) {
        errors.push(`${prefix}.box.unit: must be 'px' or 'norm'`);
      }
    }
    if (span.label !== undefined && typeof span.label !== 'string') {
      errors.push(`${prefix}.label: must be a string`);
    }
    if (span.ocr_text !== undefined && typeof span.ocr_text !== 'string') {
      errors.push(`${prefix}.ocr_text: must be a string`);
    }
    return;
  }
  errors.push(`${prefix}.type: must be 'text_block_range' or 'region_box'`);
}

function validateConnector(connector, errors) {
  if (!isPlainObject(connector)) {
    errors.push('connector: must be an object when kind is "connector"');
    return;
  }
  rejectUnknownKeys(connector, CONNECTOR_KEYS, 'connector', errors);
  if (typeof connector.from_ref !== 'string' || connector.from_ref.length === 0) {
    errors.push('connector.from_ref: must be a non-empty string');
  }
  if (typeof connector.to_ref !== 'string' || connector.to_ref.length === 0) {
    errors.push('connector.to_ref: must be a non-empty string');
  }
  if (!isNonEmptyString(connector.relation_type)) {
    errors.push('connector.relation_type: must be a non-empty string');
  }
  if (typeof connector.label !== 'string') {
    errors.push('connector.label: must be a string');
  }
  if (!ROUTING_MODES.has(connector.routing_mode)) {
    errors.push('connector.routing_mode: must be auto_orthogonal, auto_curved, or manual');
  }
  if (connector.promoted_note_file !== undefined && !isSafeRelativePath(connector.promoted_note_file)) {
    errors.push('connector.promoted_note_file: must be a safe relative path');
  }
  if (connector.directed !== undefined && typeof connector.directed !== 'boolean') {
    errors.push('connector.directed: must be a boolean');
  }
}

export function validateEntity(entity, { expectedPrivacyTier } = {}) {
  const errors = [];
  if (!isPlainObject(entity)) {
    return { valid: false, errors: ['entity: must be a JSON object'] };
  }

  for (const field of TOP_LEVEL_REQUIRED) {
    if (!(field in entity)) errors.push(`${field}: required property missing`);
  }

  if (typeof entity.id !== 'string' || !ID_RE.test(entity.id)) {
    errors.push('id: must match ^[a-z0-9][a-z0-9._-]*$');
  }
  if (!ENTITY_KINDS.has(entity.kind)) {
    errors.push('kind: must be one of note, drawing, media, board, connector, goal');
  }
  if (!isNonEmptyString(entity.title)) {
    errors.push('title: must be a non-empty string');
  }

  // Control layer
  if (!isPlainObject(entity.control)) {
    errors.push('control: must be an object');
  } else {
    rejectUnknownKeys(entity.control, CONTROL_KEYS, 'control', errors);
    for (const field of CONTROL_REQUIRED) {
      if (!(field in entity.control)) errors.push(`control.${field}: required property missing`);
    }
    if (!PRIVACY_TIERS.has(entity.control.privacy_tier)) {
      errors.push('control.privacy_tier: must be tier1_private or tier2_research');
    } else if (expectedPrivacyTier && entity.control.privacy_tier !== expectedPrivacyTier) {
      errors.push(
        `control.privacy_tier: zone mismatch (got "${entity.control.privacy_tier}", expected "${expectedPrivacyTier}")`,
      );
    }
    if (typeof entity.control.created_at !== 'string' || !ISO_DATETIME_RE.test(entity.control.created_at)) {
      errors.push('control.created_at: must be an ISO 8601 date-time string');
    }
    if (typeof entity.control.updated_at !== 'string' || !ISO_DATETIME_RE.test(entity.control.updated_at)) {
      errors.push('control.updated_at: must be an ISO 8601 date-time string');
    }
    if (entity.control.source !== undefined && typeof entity.control.source !== 'string') {
      errors.push('control.source: must be a string');
    }
    if (entity.control.sha256 !== undefined && (typeof entity.control.sha256 !== 'string' || !SHA256_RE.test(entity.control.sha256))) {
      errors.push('control.sha256: must be 64 lowercase hex characters');
    }
    if (typeof entity.control.version !== 'string' || entity.control.version.length === 0) {
      errors.push('control.version: must be a non-empty string');
    }
  }

  // Classification layer
  if (!isPlainObject(entity.classification)) {
    errors.push('classification: must be an object');
  } else {
    rejectUnknownKeys(entity.classification, CLASSIFICATION_KEYS, 'classification', errors);
    for (const field of CLASSIFICATION_REQUIRED) {
      if (!(field in entity.classification)) errors.push(`classification.${field}: required property missing`);
    }
    if (!isUniqueStringArray(entity.classification.goal_ids)) {
      errors.push('classification.goal_ids: must be an array of unique strings');
    }
    if (!isUniqueStringArray(entity.classification.topics)) {
      errors.push('classification.topics: must be an array of unique strings');
    }
    if (!CLASSIFICATION_STATUSES.has(entity.classification.status)) {
      errors.push('classification.status: must be seed, active, paused, reference, or archived');
    }
  }

  // Properties layer (allows arbitrary nested JSON)
  if (!isPlainObject(entity.properties)) {
    errors.push('properties: must be an object');
  } else if (entity.properties.display_keys !== undefined) {
    if (
      !Array.isArray(entity.properties.display_keys) ||
      !entity.properties.display_keys.every((k) => typeof k === 'string')
    ) {
      errors.push('properties.display_keys: must be an array of strings');
    }
  }

  // Representations layer
  if (!isPlainObject(entity.representations)) {
    errors.push('representations: must be an object');
  } else {
    for (const key of STANDARD_REP_PATH_KEYS) {
      const value = entity.representations[key];
      if (value !== undefined && !isSafeRelativePath(value)) {
        errors.push(`representations.${key}: must be a safe relative path`);
      }
    }
  }

  // Spans (optional)
  if (entity.spans !== undefined) {
    if (!Array.isArray(entity.spans)) {
      errors.push('spans: must be an array');
    } else {
      entity.spans.forEach((span, idx) => validateSpan(span, idx, errors));
    }
  }

  // Conditional connector requirement
  if (entity.kind === 'connector') {
    validateConnector(entity.connector, errors);
  }

  return { valid: errors.length === 0, errors };
}
