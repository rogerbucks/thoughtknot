// Shared schema constants, 3-layer metadata helpers, span checks, and save validation.
// Zero external dependencies; aligned with backbone v1.1 and ThoughtKnot's trust rules.
import { validateSpanWith } from './schema-spans.mjs';

export const WORKSPACE_COLLECTIONS = Object.freeze([
  'topics',
  'items',
  'relations',
  'questions',
  'plans',
  'sources',
  'reviews',
  'boardels',
  'layout',
  'pages',
  'containers',
  'comments',
  'outputs',
  'decisions',
  'feedback',
  'feeds',
  'provenance',
]);

export const LATER_COLLECTIONS = Object.freeze([
  'placements',
  'sections',
  'livelists',
  'recipes',
  'layouts',
  'templates',
  'captures',
  'highlights',
  'copies',
  'missions',
]);

export const MISSION_COLLECTIONS = Object.freeze([
  'now',
  'outcomes',
  'strategic_goals',
  'outcome_specs',
  'recurring_items',
  'schedule',
  'spend_ongoing',
  'spend_one_off',
  'assets',
  'contracts',
  'people',
  'glossary',
  'risks',
  'issues',
  'situations',
]);
export const RESTORED_COLLECTIONS = Object.freeze([...WORKSPACE_COLLECTIONS, ...LATER_COLLECTIONS]);
export const ALL_COLLECTIONS = Object.freeze([
  ...RESTORED_COLLECTIONS,
  ...MISSION_COLLECTIONS,
  'page_presets',
  'files',
  'journal',
  'goals',
  'entities',
]);
export const REV_CHECKED_COLLECTIONS = new Set(WORKSPACE_COLLECTIONS.filter((c) => c !== 'provenance'));
export const TRUSTED_COLLECTIONS = new Set(['items', 'relations', 'sources']);

export const TRUST_LABELS = Object.freeze(['not checked', 'my link', 'official']);
export const PRIVACY_TIERS = Object.freeze(['tier1_private', 'tier2_research']);
export const LIFECYCLE_STATUSES = Object.freeze(['seed', 'active', 'paused', 'planned', 'reference', 'archived']);
export const ROUTING_MODES = Object.freeze(['auto_orthogonal', 'auto_curved', 'manual']);
export const ZONES = Object.freeze({
  research: 'tier2_research',
  private: 'tier1_private',
});

export const RECORD_LIMIT_BYTES = 900_000;
const LONG_FIELDS = new Set([
  'text',
  'body',
  'detail',
  'note',
  'definition',
  'why',
  'summary',
  'content',
  'md',
  'result',
]);
const ENTRY_LIMIT = 2000;
const SAFE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const ISO_DATETIME_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-]\d{2}:\d{2})$/;

export class Refusal extends Error {
  constructor(code, message) {
    super(message);
    this.name = 'Refusal';
    this.code = code;
  }
}

export function isPlainObject(v) {
  return v !== null && typeof v === 'object' && !Array.isArray(v);
}
export function isSafeId(id) {
  return typeof id === 'string' && SAFE_ID_RE.test(id) && !id.includes('..');
}
export function isValidIsoDateTime(value) {
  return typeof value === 'string' && ISO_DATETIME_RE.test(value) && Number.isFinite(Date.parse(value));
}
export function isSafeRelPath(rel) {
  return (
    typeof rel === 'string' &&
    rel.length > 0 &&
    !rel.startsWith('/') &&
    !rel.startsWith('\\') &&
    !/^[A-Za-z]:/.test(rel) &&
    !rel.split(/[\\/]/).some((seg) => seg === '..' || seg === '')
  );
}
export function zoneForTier(tier) {
  if (tier === 'tier1_private') return 'private';
  if (tier === 'tier2_research') return 'research';
  throw new Refusal('schema', `Unknown privacy tier: ${String(tier)}`);
}
export function tierForZone(zone) {
  if (!Object.prototype.hasOwnProperty.call(ZONES, zone))
    throw new Refusal('schema', `Unknown vault zone: ${String(zone)}`);
  return ZONES[zone];
}

function isSafeAddress(s) {
  if (s.startsWith('https://')) return true;
  if (s.startsWith('#')) return /^#[A-Za-z0-9_-]+$/.test(s);
  return false;
}

function checkValue(key, value, prefix) {
  if (value === null || value === undefined || typeof value === 'boolean') return;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Refusal('schema', `${prefix}${key} must be a finite number.`);
    return;
  }
  if (typeof value === 'string') {
    const limit = LONG_FIELDS.has(key) ? 200_000 : 20_000;
    if (value.length > limit) throw new Refusal('schema', `${prefix}${key} is too long.`);
    const isAddr = key === 'url' || key.endsWith('Url') || key === 'href';
    if (isAddr && value.length > 0 && !isSafeAddress(value)) {
      throw new Refusal('schema', `${prefix}${key} must be an https:// link or #anchor.`);
    }
    return;
  }
  if (Array.isArray(value)) {
    if (value.length > ENTRY_LIMIT) throw new Refusal('schema', `${prefix}${key} has too many entries.`);
    for (let i = 0; i < value.length; i += 1) checkValue(String(i), value[i], `${prefix}${key}.`);
    return;
  }
  if (isPlainObject(value)) {
    const entries = Object.entries(value);
    if (entries.length > ENTRY_LIMIT) throw new Refusal('schema', `${prefix}${key} has too many fields.`);
    for (const [k, v] of entries) checkValue(k, v, `${prefix}${key}.`);
  }
}

export function validateSpan(span, idx = 0) {
  return validateSpanWith(span, idx, { Refusal, isPlainObject, isSafeRelPath });
}

/**
 * Normalises a record into ThoughtKnot's 3-layer metadata shape while
 * preserving every original field so round-tripping stays lossless.
 */
export function ensureThreeLayerMeta(record, { zone, nowIso = new Date().toISOString(), source = 'studio' } = {}) {
  const tier = tierForZone(zone);
  const out = { ...record };

  const existingControl = isPlainObject(out.control) ? out.control : {};
  const control = {
    privacy_tier: existingControl.privacy_tier || tier,
    created_at: existingControl.created_at || out.createdAt || nowIso,
    updated_at: nowIso,
    source: existingControl.source || source,
    version: existingControl.version || '1.1.0',
  };
  if (existingControl.sha256) control.sha256 = existingControl.sha256;
  if (control.privacy_tier !== tier) {
    throw new Refusal(
      'privacy',
      `Record privacy_tier "${control.privacy_tier}" does not match zone "${zone}" (${tier}).`,
    );
  }

  const existingClass = isPlainObject(out.classification) ? out.classification : {};
  const goalIds = Array.isArray(existingClass.goal_ids) ? [...new Set(existingClass.goal_ids.map(String))] : [];
  const rawTopics = Array.isArray(existingClass.topics) ? existingClass.topics : out.topic ? [String(out.topic)] : [];
  const topics = [...new Set(rawTopics.map(String))];
  const lifecycle = LIFECYCLE_STATUSES.includes(existingClass.status) ? existingClass.status : 'active';
  const classification = { goal_ids: goalIds, topics, status: lifecycle };

  const existingProps = isPlainObject(out.properties)
    ? { ...out.properties }
    : isPlainObject(out.props)
      ? { ...out.props }
      : {};
  if (existingProps.display_keys !== undefined) {
    if (!Array.isArray(existingProps.display_keys) || !existingProps.display_keys.every((k) => typeof k === 'string')) {
      throw new Refusal('schema', 'properties.display_keys must be a list of strings.');
    }
  }

  if (isPlainObject(out.representations)) {
    for (const [k, v] of Object.entries(out.representations)) {
      if (typeof v === 'string' && v.length > 0 && !isSafeRelPath(v)) {
        throw new Refusal('schema', `representations.${k} must be a safe relative path.`);
      }
    }
  }

  // Keep trust_status aligned with legacy status only when status is a trust label (never overwrite Mission workflow status).
  if (out.trust_status !== undefined || (out.status !== undefined && TRUST_LABELS.includes(out.status))) {
    const label = out.trust_status ?? out.status;
    if (TRUST_LABELS.includes(label)) {
      out.trust_status = label;
      if (out.status === undefined || TRUST_LABELS.includes(out.status)) {
        out.status = label;
      }
    }
  }

  out.control = control;
  out['classification'] = classification;
  out.properties = existingProps;
  if (Array.isArray(out.spans)) {
    out.spans.forEach((s, i) => validateSpan(s, i));
  }
  return out;
}

/**
 * Checks every invariant before a record hits disk.
 * Mirrors Swift SaveChecks: size cap, safe links, collection membership, trust labels,
 * strict ISO-8601 verifiedAt stamps, monotonic rev, and human-only Confirm.
 */
export function checkRecordSave({
  collection,
  id,
  record,
  zone,
  source = 'page',
  stored = null,
  confirmedByHost = false,
}) {
  if (!ALL_COLLECTIONS.includes(collection)) {
    throw new Refusal('schema', `Unknown collection: ${collection}`);
  }
  if (!isSafeId(id)) {
    throw new Refusal('schema', `Invalid record id: ${String(id)}`);
  }
  if (!isPlainObject(record)) {
    throw new Refusal('schema', `A ${collection} record must be an object.`);
  }
  const bytes = Buffer.byteLength(JSON.stringify(record), 'utf8');
  if (bytes > RECORD_LIMIT_BYTES) {
    throw new Refusal('schema', `That ${collection} record is too big to save.`);
  }
  for (const [k, v] of Object.entries(record)) checkValue(k, v, '');

  if (collection !== 'topics' && RESTORED_COLLECTIONS.includes(collection)) {
    if (typeof record.topic !== 'string' || !record.topic) {
      throw new Refusal('schema', `A ${collection} record must belong to a workspace (topic).`);
    }
  }
  if (record.name !== undefined && record.name !== null && typeof record.name !== 'string') {
    throw new Refusal('schema', 'Name must be text.');
  }
  if (Array.isArray(record.spans)) {
    record.spans.forEach((s, i) => validateSpan(s, i));
  }

  // Trust label checks on items and relations (supports both trust_status and legacy status).
  const incomingTrust = record.trust_status ?? record.status;
  if (TRUSTED_COLLECTIONS.has(collection) && incomingTrust !== undefined && incomingTrust !== null) {
    if (typeof incomingTrust !== 'string' || !TRUST_LABELS.includes(incomingTrust)) {
      throw new Refusal('schema', `Unknown trust label: ${String(incomingTrust)}`);
    }
  }

  const storedTrust = stored?.trust_status ?? stored?.status;
  const alreadyOfficial = storedTrust === 'official';
  const raisingToOfficial = TRUSTED_COLLECTIONS.has(collection) && incomingTrust === 'official' && !alreadyOfficial;

  if (raisingToOfficial) {
    if (source === 'restore' || source === 'sync') {
      if (!isValidIsoDateTime(record.verifiedAt)) {
        throw new Refusal(
          'trust',
          'Only a person can mark something official (verifiedAt must be a valid ISO-8601 timestamp).',
        );
      }
    } else if (!confirmedByHost) {
      throw new Refusal('confirm_required', 'Raising a record to official requires the host Confirm button.');
    }
  }

  let candidate = { ...record, id };
  if (
    TRUSTED_COLLECTIONS.has(collection) &&
    alreadyOfficial &&
    !confirmedByHost &&
    !['restore', 'sync'].includes(source)
  ) {
    const skip = new Set(['rev', 'control', 'verifiedAt', 'trust_status', 'status', 'x', 'y', 'w', 'h']);
    const norm = (o) =>
      JSON.stringify(
        Object.entries(o || {})
          .filter(([k, v]) => !skip.has(k) && v !== undefined)
          .sort(),
      );
    if (norm(stored) !== norm(candidate)) {
      candidate = {
        ...candidate,
        trust_status: 'not checked',
        ...(candidate.status === 'official' ? { status: 'not checked' } : {}),
      };
      delete candidate.verifiedAt;
    }
  }
  const normalised = ensureThreeLayerMeta(candidate, { zone, source });

  // Monotonic rev check on workspace collections (except provenance).
  if (REV_CHECKED_COLLECTIONS.has(collection) && stored && typeof stored.rev === 'number') {
    const strip = (o) => {
      const c = { ...o };
      if (isPlainObject(c.control)) c.control = { ...c.control, updated_at: undefined, created_at: undefined };
      return JSON.stringify(c);
    };
    if (strip(stored) !== strip(normalised) && (typeof record.rev !== 'number' || record.rev <= stored.rev)) {
      throw new Refusal('aborted', `Stale save for ${collection}/${id}: rev ${record.rev} <= ${stored.rev}.`);
    }
  }
  return normalised;
}

export function pickDisplayProperties(record) {
  const props = isPlainObject(record?.properties) ? record.properties : {};
  const keys = Array.isArray(props.display_keys)
    ? props.display_keys
    : Object.keys(props).filter((k) => k !== 'display_keys');
  const picked = {};
  for (const keyPath of keys) {
    let cur = props;
    let found = true;
    for (const part of keyPath.split('.')) {
      if (!isPlainObject(cur) || !Object.prototype.hasOwnProperty.call(cur, part)) {
        found = false;
        break;
      }
      cur = cur[part];
    }
    if (found) picked[keyPath] = cur;
  }
  return picked;
}
