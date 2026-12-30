// Declarative Type & Field Registry — zero-dependency single source of truth for ThoughtKnot.
// Zero external dependencies and zero Node built-in imports so it runs in both Node and the browser UI.
import { BUILTIN_TYPES } from './type-registry-defs.mjs';

export { BUILTIN_TYPES };

const VALID_GROUPS = new Set(['workspace', 'later', 'mission', 'system']);
const VALID_ROLES = new Set(['element', 'container', 'lens']);
const VALID_FIELD_TYPES = new Set(['text', 'textarea', 'number', 'date', 'select', 'boolean', 'tags']);
const VALID_CITABLE = new Set(['research', 'planning', false]);
const TRUST_OPT_OUT_IDS = new Set([
  'layout',
  'layouts',
  'placements',
  'provenance',
  'journal',
  'feedback',
  'outputs',
  'captures',
  'copies',
  'files',
  'page_presets',
]);
const TYPE_ID_RE = /^[a-z][a-z0-9_]{0,63}$/;
const FIELD_KEY_RE = /^[a-z][a-zA-Z0-9_]{0,63}$/;
const QUERYABLE_KEY_RE = /^[a-z][a-z0-9_]{0,63}$/;

const registry = new Map();

function normalizeField(field, typeId) {
  if (!field || typeof field !== 'object' || Array.isArray(field)) {
    throw new TypeError(`Type "${typeId}" field definition must be an object.`);
  }
  const key = String(field.key || '').trim();
  if (!FIELD_KEY_RE.test(key)) {
    throw new TypeError(`Type "${typeId}" has invalid field key: "${key}".`);
  }
  const type = String(field.type || 'text');
  if (!VALID_FIELD_TYPES.has(type)) {
    throw new TypeError(`Type "${typeId}" field "${key}" has unsupported type: "${type}".`);
  }
  const queryable = Boolean(field.queryable);
  if (queryable && !QUERYABLE_KEY_RE.test(key)) {
    throw new TypeError(`Type "${typeId}" queryable field "${key}" must be lowercase snake_case.`);
  }
  const out = {
    key,
    label: String(field.label || key),
    type,
    required: Boolean(field.required),
    searchable: Boolean(field.searchable),
    queryable,
  };
  if (Array.isArray(field.enum) && field.enum.length > 0) {
    out.enum = Object.freeze(field.enum.map(String));
  }
  if (typeof field.unit === 'string' && field.unit) {
    out.unit = field.unit;
  }
  return Object.freeze(out);
}

function normalizeTypeDef(def) {
  if (!def || typeof def !== 'object' || Array.isArray(def)) {
    throw new TypeError('Data type definition must be an object.');
  }
  const id = String(def.id || '').trim();
  if (!TYPE_ID_RE.test(id)) {
    throw new TypeError(`Invalid data type id: "${id}".`);
  }
  const group = String(def.group || 'system');
  if (!VALID_GROUPS.has(group)) {
    throw new TypeError(`Type "${id}" has invalid group: "${group}".`);
  }
  const citable = def.citable === undefined ? false : def.citable;
  if (!VALID_CITABLE.has(citable)) {
    throw new TypeError(`Type "${id}" has invalid citable value: "${String(citable)}".`);
  }
  const role = def.role === undefined ? 'element' : String(def.role);
  if (!VALID_ROLES.has(role)) {
    throw new TypeError(`Type "${id}" has invalid role: "${role}".`);
  }
  const rawFields = Array.isArray(def.fields) ? def.fields : [];
  const fields = Object.freeze(rawFields.map((f) => normalizeField(f, id)));
  const out = {
    id,
    label: String(def.label || id),
    icon: String(def.icon || '📄'),
    group,
    role,
    readable: Boolean(def.readable),
    writable: Boolean(def.writable),
    liveMission: Boolean(def.liveMission),
    citable,
    revChecked: Boolean(def.revChecked),
    trusted: def.trusted === undefined ? !TRUST_OPT_OUT_IDS.has(id) : Boolean(def.trusted),
    fields,
  };
  if (typeof def.defaultLayout === 'string' && def.defaultLayout) {
    out.defaultLayout = def.defaultLayout;
  }
  if (typeof def.liveOrder === 'number' && Number.isFinite(def.liveOrder)) {
    out.liveOrder = def.liveOrder;
  }
  return Object.freeze(out);
}

/** Registers or replaces a declarative data type definition in the live registry. */
export function registerDataType(def) {
  const normalized = normalizeTypeDef(def);
  registry.set(normalized.id, normalized);
  return normalized;
}

for (const builtin of BUILTIN_TYPES) {
  registerDataType({
    ...builtin,
    trusted: builtin.trusted || !TRUST_OPT_OUT_IDS.has(builtin.id),
  });
}

/** Returns the registered type definition for id, or null if unknown. */
export function getTypeDef(id) {
  if (typeof id !== 'string' || !id) return null;
  return registry.get(id) || null;
}

/** Returns the canonical node role ('element' | 'container' | 'lens') for a collection. */
export function roleForCollection(collection) {
  return getTypeDef(collection)?.role || 'element';
}

/** Returns the canonical defaultLayout for a container collection, or null if none. */
export function defaultLayoutForCollection(collection) {
  return getTypeDef(collection)?.defaultLayout || null;
}

/** Lists registered type definitions matching an optional property filter object. */
export function listTypes(filter = null) {
  const all = [...registry.values()];
  if (!filter || typeof filter !== 'object') return all;
  return all.filter((def) => {
    for (const [k, v] of Object.entries(filter)) {
      if (v === undefined) continue;
      if (def[k] !== v) return false;
    }
    return true;
  });
}

/** Derives every canonical collection array and allowlist Set from the registry. */
export function deriveCollectionLists() {
  const allDefs = [...registry.values()];
  const workspace = allDefs.filter((d) => d.group === 'workspace').map((d) => d.id);
  const later = allDefs.filter((d) => d.group === 'later').map((d) => d.id);
  const mission = allDefs.filter((d) => d.group === 'mission').map((d) => d.id);
  const system = allDefs.filter((d) => d.group === 'system').map((d) => d.id);
  const restored = [...workspace, ...later];
  const all = [...restored, ...mission, ...system];
  const revChecked = new Set(allDefs.filter((d) => d.revChecked).map((d) => d.id));
  const trusted = new Set(allDefs.filter((d) => d.trusted).map((d) => d.id));
  const allowedRead = new Set(allDefs.filter((d) => d.readable).map((d) => d.id));
  const appWritable = new Set(allDefs.filter((d) => d.writable).map((d) => d.id));
  const liveMissionStores = allDefs
    .filter((d) => d.liveMission)
    .sort((a, b) => (a.liveOrder ?? 999) - (b.liveOrder ?? 999))
    .map((d) => d.id);
  const researchCiting = new Set(allDefs.filter((d) => d.citable === 'research').map((d) => d.id));
  const planningCiting = new Set(allDefs.filter((d) => d.citable === 'planning').map((d) => d.id));

  return {
    WORKSPACE_COLLECTIONS: Object.freeze(workspace),
    LATER_COLLECTIONS: Object.freeze(later),
    MISSION_COLLECTIONS: Object.freeze(mission),
    RESTORED_COLLECTIONS: Object.freeze(restored),
    ALL_COLLECTIONS: Object.freeze(all),
    REV_CHECKED_COLLECTIONS: revChecked,
    TRUSTED_COLLECTIONS: trusted,
    ALLOWED_READ_COLLECTIONS: allowedRead,
    APP_WRITABLE_COLLECTIONS: appWritable,
    LIVE_MISSION_STORES: Object.freeze(liveMissionStores),
    RESEARCH_CITING_COLLECTIONS: researchCiting,
    PLANNING_CITING_COLLECTIONS: planningCiting,
  };
}

/** Builds a safe default record for typeId from its declarative field definitions. */
export function buildDefaultRecord(typeId, overrides = {}) {
  const def = getTypeDef(typeId);
  const out = { rev: 1 };
  const humanLabel = String(def?.label || typeId || 'record').replace(/_/g, ' ');

  if (def) {
    const primaryKey =
      def.fields.find((f) => ['title', 'name', 'term', 'question', 'body'].includes(f.key))?.key ||
      def.fields.find((f) => f.required && (f.type === 'text' || f.type === 'textarea'))?.key;
    if (primaryKey) out[primaryKey] = `New ${humanLabel}`;

    for (const f of def.fields) {
      if (f.key in out) continue;
      if (f.key === 'trust_status') {
        out.trust_status = 'not checked';
      } else if (f.key === 'status' && Array.isArray(f.enum) && f.enum.length > 0) {
        out.status = f.enum.includes('active') ? 'active' : f.enum[0];
      } else if (f.type === 'boolean') {
        out[f.key] = false;
      } else if (f.type === 'tags') {
        out[f.key] = [];
      }
    }
    if (def.liveMission && !('trust_status' in out)) {
      out.trust_status = 'not checked';
    }
  } else {
    out.title = `New ${humanLabel}`;
    out.status = 'active';
    out.trust_status = 'not checked';
  }

  return overrides && typeof overrides === 'object' ? { ...out, ...overrides } : out;
}

/** Extracts concatenated searchable text from rec based on typeId's searchable fields. */
export function extractSearchableText(typeId, rec) {
  if (!rec || typeof rec !== 'object') return '';
  const def = getTypeDef(typeId);
  const keys = def
    ? def.fields.filter((f) => f.searchable).map((f) => f.key)
    : ['title', 'name', 'note', 'text', 'summary', 'body', 'description', 'term', 'definition', 'question', 'answer'];
  const parts = [];
  for (const key of keys) {
    const val = rec[key];
    if (typeof val === 'string' && val.trim()) parts.push(val.trim());
    else if (Array.isArray(val) && val.length > 0) {
      const joined = val.filter((v) => typeof v === 'string' && v.trim()).join(' ');
      if (joined) parts.push(joined);
    }
  }
  return parts.join('\n');
}

/** Returns a fresh Set of all safe lowercase field keys marked queryable across all registered types. */
export function getQueryableFieldKeys() {
  const keys = new Set();
  for (const def of registry.values()) {
    for (const f of def.fields) {
      if (f.queryable && QUERYABLE_KEY_RE.test(f.key)) {
        keys.add(f.key);
      }
    }
  }
  return keys;
}
