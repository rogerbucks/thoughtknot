// Pure scoping, sanitization, and audit helpers for ThoughtKnot MCP scope profiles (#3279).
import { Refusal, isPlainObject, isSafeId } from './schema.mjs';
import { deriveCollectionLists } from './type-registry.mjs';

const CLIENT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
export const TOPIC_PREFIX_RE = /^[a-z0-9][a-z0-9_-]{1,31}-$/;
const REF_STRIP_KEYS = new Set([
  'goal_ids',
  'goalId',
  'outcome_ids',
  'mission_ids',
  'contract_ids',
  'risk_ids',
  'issue_ids',
  'source_ids',
  'source_refs',
  'source_ref',
  'email_message_id',
  'account_ref',
  'provenance',
  '_mission_store',
]);

export const PROFILES = Object.freeze(['trusted', 'external-research']);

export const EXTERNAL_DEFAULT_COLLECTIONS = Object.freeze([
  'topics',
  'items',
  'relations',
  'questions',
  'decisions',
  'plans',
  'pages',
  'placements',
  'sections',
  'livelists',
  'containers',
  'comments',
  'boardels',
]);

export const EXTERNAL_HARD_BLOCKED_COLLECTIONS = Object.freeze([
  ...new Set([
    ...deriveCollectionLists().LIVE_MISSION_STORES,
    'sources',
    'files',
    'journal',
    'recipes',
    'feeds',
    'provenance',
    'page_presets',
  ]),
]);

export const HARD_BLOCKED_SET = new Set(EXTERNAL_HARD_BLOCKED_COLLECTIONS);
export const EXTERNAL_DEFAULT_SET = new Set(EXTERNAL_DEFAULT_COLLECTIONS);

export const EXTERNAL_READ_TOOLS = Object.freeze([
  'thoughtknot_list_types',
  'thoughtknot_list',
  'thoughtknot_get',
  'thoughtknot_search',
]);

export const EXTERNAL_PROPOSE_TOOLS = Object.freeze([
  'thoughtknot_propose_note',
  'thoughtknot_propose_connector',
  'thoughtknot_propose_record',
  'thoughtknot_propose_container',
  'thoughtknot_propose_placements',
]);

export function topicInScope(scope, topicId) {
  if (!scope?.isExternal) return true;
  const tid = typeof topicId === 'string' ? topicId.trim() : '';
  if (!tid) return false;
  if (scope.topics?.has(tid)) return true;
  return Boolean(scope.allowCreateTopics && scope.topicPrefix && tid.startsWith(scope.topicPrefix));
}

export function effectiveTopicList(scope, store = null) {
  if (!scope?.isExternal) return null;
  const base = Array.isArray(scope.topicList) ? [...scope.topicList] : [];
  if (!scope.allowCreateTopics || !scope.topicPrefix || !store) return base;
  const seen = new Set(base);
  const pfx = scope.topicPrefix;
  const add = (tid) => {
    if (typeof tid === 'string' && tid.startsWith(pfx) && !seen.has(tid)) {
      seen.add(tid);
      base.push(tid);
    }
  };
  const db = store?.coordinator?.researchDb;
  if (db?.isOpen?.()) {
    const len = pfx.length;
    const rows = db.db
      .prepare(
        `SELECT id, topic, kind, properties_json FROM nodes
         WHERE deleted_at IS NULL AND (substr(topic, 1, ?) = ? OR (kind = 'topic' AND (substr(id, 1, ?) = ? OR substr(json_extract(properties_json,'$._legacy_id'), 1, ?) = ?)))`,
      )
      .all(len, pfx, len, pfx, len, pfx);
    for (const r of rows) {
      add(r.topic);
      if (r.kind === 'topic') {
        add(r.id);
        try {
          const p = JSON.parse(r.properties_json || '{}');
          if (p._legacy_id) add(String(p._legacy_id));
        } catch {
          /* ignore */
        }
      }
    }
    return base;
  }
  try {
    for (const t of store.list('research', 'topics') || []) add(t?.id);
  } catch {
    /* ignore */
  }
  return base;
}

export function uniformScopeRefusal() {
  return new Refusal('not_found', 'Record not found or out of scope.');
}

export function validateClientId(raw) {
  if (raw === undefined || raw === null || raw === '') return null;
  const s = String(raw).trim();
  if (!CLIENT_ID_RE.test(s)) {
    throw new Refusal('schema', 'Invalid --client-id label (use 1-64 chars: A-Z, a-z, 0-9, ., _, :, -).');
  }
  return s;
}

export function isCollectionAllowed(scope, col) {
  if (!scope?.isExternal) return true;
  if (typeof col !== 'string' || !col || HARD_BLOCKED_SET.has(col)) return false;
  return Boolean(scope.collections?.has(col));
}

export function isToolAllowed(scope, toolName) {
  if (!scope?.isExternal) return true;
  return Boolean(scope.allowedTools?.has(String(toolName || '')));
}

export function filterToolsForScope(tools, scope) {
  if (!scope?.isExternal) return tools;
  return tools.filter((t) => scope.allowedTools?.has(t.name));
}

function refPrefix(ref) {
  if (typeof ref !== 'string') return null;
  const slash = ref.indexOf('/');
  return slash > 0 ? ref.slice(0, slash) : null;
}

function refAllowed(ref, scope) {
  const prefix = refPrefix(ref);
  if (!prefix) return true;
  return isCollectionAllowed(scope, prefix);
}

export function lookupNodeMeta(store, ref) {
  if (!store || typeof ref !== 'string' || !ref) return null;
  const db = store?.coordinator?.researchDb;
  if (db?.isOpen?.()) {
    const slash = ref.indexOf('/');
    const colPart = slash > 0 ? ref.slice(0, slash) : null;
    const legId = slash > 0 ? ref.slice(slash + 1) : ref;
    let row = db.db
      .prepare('SELECT id, kind, topic, properties_json FROM nodes WHERE id = ? AND deleted_at IS NULL')
      .get(ref);
    if (!row && colPart) {
      row = db.db
        .prepare(
          `SELECT id, kind, topic, properties_json FROM nodes
           WHERE deleted_at IS NULL
             AND (json_extract(properties_json,'$._legacy_collection')=? OR json_extract(properties_json,'$._mission_store')=?)
             AND (json_extract(properties_json,'$._legacy_id')=? OR id=?) LIMIT 1`,
        )
        .get(colPart, colPart, legId, legId);
    }
    if (!row) {
      row = db.db
        .prepare(
          `SELECT id, kind, topic, properties_json FROM nodes
           WHERE deleted_at IS NULL AND json_extract(properties_json,'$._legacy_id')=? LIMIT 1`,
        )
        .get(ref);
    }
    if (!row) return null;
    let props;
    try {
      props = JSON.parse(row.properties_json || '{}');
    } catch {
      props = {};
    }
    const collection = String(props._legacy_collection || props._mission_store || row.kind || '');
    const topic =
      collection === 'topics' || row.kind === 'topic'
        ? String(props._legacy_id || row.id || '')
        : row.topic
          ? String(row.topic)
          : null;
    return { collection, topic };
  }
  const slash = ref.indexOf('/');
  const colPart = slash > 0 ? ref.slice(0, slash) : null;
  const idPart = slash > 0 ? ref.slice(slash + 1) : ref;
  const cols = colPart ? [colPart] : [...EXTERNAL_DEFAULT_COLLECTIONS, ...EXTERNAL_HARD_BLOCKED_COLLECTIONS];
  for (const col of cols) {
    if (!isSafeId(idPart)) continue;
    try {
      const hit = store.get('research', col, idPart);
      if (hit) {
        return {
          collection: col,
          topic: col === 'topics' ? String(hit.id || idPart) : hit.topic ? String(hit.topic) : null,
        };
      }
    } catch {
      // Ignore unknown collections during lookup.
    }
  }
  return null;
}

export function nodeRefInScope(ref, scope, store = null) {
  if (!scope?.isExternal) return true;
  if (typeof ref !== 'string' || !ref) return false;
  if (!refAllowed(ref, scope)) return false;
  if (!store) return true;
  // A record that isn't there gets the same answer as one that is hidden, so the two can't be told apart.
  const meta = lookupNodeMeta(store, ref);
  if (!meta) return false;
  if (!isCollectionAllowed(scope, meta.collection)) return false;
  return Boolean(meta.topic && topicInScope(scope, meta.topic));
}

export function recordInTopicScope(col, rec, scope, store = null) {
  if (!scope?.isExternal) return true;
  if (!rec || !isCollectionAllowed(scope, col)) return false;
  if (col === 'topics') return topicInScope(scope, String(rec.id || ''));
  const recTopic = rec.topic ? String(rec.topic) : '';
  if (!topicInScope(scope, recTopic)) return false;
  if (col === 'relations') {
    if (!nodeRefInScope(rec.from, scope, store) || !nodeRefInScope(rec.to, scope, store)) return false;
  }
  if (col === 'placements') {
    const parentRef = rec.parent_id ?? rec.page;
    const childRef = rec.child_id ?? rec.el?.id;
    if (parentRef && !nodeRefInScope(String(parentRef), scope, store)) return false;
    if (childRef && !nodeRefInScope(String(childRef), scope, store)) return false;
  }
  return true;
}

function cleanRefArray(arr, scope) {
  if (!Array.isArray(arr)) return [];
  return arr.filter((entry) => {
    if (typeof entry === 'string') return refAllowed(entry, scope);
    if (!isPlainObject(entry)) return false;
    for (const key of ['collection', 'store', 'targetCollection']) {
      if (entry[key] && !isCollectionAllowed(scope, String(entry[key]))) return false;
    }
    for (const key of ['ref', 'target', 'id', 'from', 'to', 'source_file']) {
      if (typeof entry[key] === 'string' && !refAllowed(entry[key], scope)) return false;
    }
    return true;
  });
}

function sanitizeProperties(rawProps) {
  if (!isPlainObject(rawProps)) return rawProps;
  const out = {};
  for (const [k, v] of Object.entries(rawProps)) {
    if (REF_STRIP_KEYS.has(k)) continue;
    out[k] = v;
  }
  return out;
}

export function sanitizeRecordForScope(col, rec, scope) {
  if (!scope?.isExternal || !isPlainObject(rec)) return rec;
  const out = {};
  for (const [k, v] of Object.entries(rec)) {
    if (REF_STRIP_KEYS.has(k)) continue;
    out[k] = v;
  }
  if (isPlainObject(rec.classification)) {
    const nextClass = { ...rec.classification };
    nextClass.goal_ids = [];
    if (Array.isArray(nextClass.topics)) {
      nextClass.topics = nextClass.topics.map(String).filter((t) => topicInScope(scope, t));
    }
    out.classification = nextClass;
  }
  if (isPlainObject(rec.properties)) out.properties = sanitizeProperties(rec.properties);
  if (Array.isArray(rec.spans)) out.spans = cleanRefArray(rec.spans, scope);
  for (const k of ['citations', 'references', 'linked_records', 'refs']) {
    if (Array.isArray(rec[k])) out[k] = cleanRefArray(rec[k], scope);
  }
  if (col === 'relations' && isPlainObject(out.properties)) {
    if (typeof out.properties.from_ref === 'string' && !refAllowed(out.properties.from_ref, scope)) {
      delete out.properties.from_ref;
    }
    if (typeof out.properties.to_ref === 'string' && !refAllowed(out.properties.to_ref, scope)) {
      delete out.properties.to_ref;
    }
  }
  return out;
}

export function sanitizeSearchHit(hit, scope, store = null) {
  if (!scope?.isExternal || !hit) return hit;
  const col = String(hit.collection || '');
  const topic = String(hit.topic || '');
  if (!isCollectionAllowed(scope, col) || !topicInScope(scope, topic)) return null;
  if (col === 'relations' && store) {
    const rec = store.get('research', 'relations', String(hit.record_id || ''));
    if (!rec || !recordInTopicScope('relations', rec, scope, store)) return null;
  }
  if (col === 'placements' && store) {
    const rec = store.get('research', 'placements', String(hit.record_id || ''));
    if (!rec || !recordInTopicScope('placements', rec, scope, store)) return null;
  }
  const cleanSnippet =
    typeof hit.snippet === 'string' ? hit.snippet.replace(/"goal_ids"\s*:\s*\[[^\]]*\]/g, '"goal_ids":[]') : '';
  return {
    collection: col,
    record_id: String(hit.record_id || ''),
    title: String(hit.title || ''),
    topic,
    status: String(hit.status || 'not checked'),
    snippet: cleanSnippet,
    rank: hit.rank,
    // The search has already left out what this scope can't see.
    ...(hit.found_inside
      ? { found_inside: hit.found_inside, found_count: hit.found_count, only_inside: hit.only_inside }
      : {}),
    ...(hit.in_notes ? { in_notes: hit.in_notes } : {}),
  };
}

function safeAuditLabel(val) {
  if (val === undefined || val === null || val === '') return null;
  const s = String(val).trim();
  return isSafeId(s) ? s : null;
}

export function emitScopeAudit(scope, { tool, collection = null, topic = null, status = 'ok', writer = null } = {}) {
  if (!scope?.isExternal) return;
  const entry = {
    ts: new Date().toISOString(),
    profile: scope.profile,
    client_id: scope.clientId || null,
    tool: typeof tool === 'string' ? tool : 'unknown',
    collection: safeAuditLabel(collection),
    topic: safeAuditLabel(topic),
    status: typeof status === 'string' ? status : 'ok',
  };
  const line = `${JSON.stringify(entry)}\n`;
  if (typeof writer === 'function') writer(entry);
  else process.stderr.write(line);
}
