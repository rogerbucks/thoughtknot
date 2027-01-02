// Shared zero-dependency Horizon Objectives readiness, prerequisite lookup, and promotion logic (#4000).
// Single source of truth used by both `src/objectives-derived.mjs` (Node/MCP) and `web/objectives-shelf.js` (UI).

export const OBJ_MET_STATUSES = new Set(['done', 'complete', 'completed', 'closed', 'resolved', 'shipped']);

export const OBJ_COMPUTED_KEYS = Object.freeze([
  'stage',
  'unlocked',
  'total_prereqs',
  'met_prereqs',
  'unmet_ids',
  'prerequisites',
  'promotedTarget',
  'raw',
]);

const trimStr = (v) => String(v ?? '').trim();
const normStatus = (v) =>
  trimStr(v)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

/** Strips temporary computed display properties so they are never persisted back into the vault. */
export function stripObjectiveDisplayFields(obj) {
  if (!obj || typeof obj !== 'object') return {};
  const base = obj.raw && typeof obj.raw === 'object' ? obj.raw : obj;
  const clean = { ...base };
  for (const key of OBJ_COMPUTED_KEYS) delete clean[key];
  return clean;
}

/** Normalizes `depends_on` from an array or comma-separated string into unique non-empty tokens. */
export function normalizeObjectiveDeps(val) {
  const raw = Array.isArray(val) ? val : typeof val === 'string' ? val.split(',') : [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const tok = trimStr(item);
    if (tok && !seen.has(tok)) {
      seen.add(tok);
      out.push(tok);
    }
  }
  return out;
}

/** Builds a lookup resolving prerequisites by exact ID, mission code (e.g. M1), or unique title. */
export function buildPrerequisiteLookup({
  outcomes = [],
  strategicGoals = [],
  goals = [],
  schedule = [],
  objectives = [],
} = {}) {
  const byId = new Map();
  const kindById = new Map();
  const byCode = new Map();
  const byTitle = new Map();
  const candidates = [];

  for (const [kind, list] of [
    ['outcomes', outcomes],
    ['strategic_goals', strategicGoals],
    ['goals', goals],
    ['schedule', schedule],
    ['objectives', objectives],
  ]) {
    for (const rec of Array.isArray(list) ? list : []) {
      const id = trimStr(rec?.id);
      if (!id || byId.has(id)) continue;
      byId.set(id, rec);
      kindById.set(id, kind);
    }
  }

  // Follow a promoted objective to its live `outcomes` mission so status and shared titles resolve as one target.
  const followPromoted = (rec) => {
    if (!rec || kindById.get(trimStr(rec.id)) !== 'objectives') return rec;
    const promId = trimStr(rec.promoted_outcome_id);
    if (promId && byId.has(promId)) return byId.get(promId);
    return rec;
  };

  const registerUnique = (map, key, rec) => {
    const k = trimStr(key).toLowerCase();
    if (!k) return;
    const canon = followPromoted(rec);
    if (!map.has(k)) {
      map.set(k, canon);
    } else {
      const prev = map.get(k);
      if (prev && followPromoted(prev)?.id !== canon?.id) map.set(k, null);
    }
  };

  for (const [id, rec] of byId.entries()) {
    const kind = kindById.get(id);
    registerUnique(byCode, rec.code, rec);
    registerUnique(byTitle, rec.short_title, rec);
    registerUnique(byTitle, rec.title || rec.name, rec);
    if (kind === 'outcomes' || kind === 'strategic_goals' || kind === 'goals') {
      const code = trimStr(rec.code);
      const name = trimStr(rec.short_title || rec.title || rec.name || id);
      const status = normStatus(rec.status || rec.lifecycle_status);
      candidates.push({
        id,
        kind,
        label: code ? `${code} · ${name}` : name,
        met: OBJ_MET_STATUSES.has(status),
      });
    }
  }

  const resolve = (token) => {
    const rawTok = trimStr(token);
    if (!rawTok) return null;
    if (byId.has(rawTok)) return followPromoted(byId.get(rawTok));
    const low = rawTok.toLowerCase();
    return byCode.get(low) || byTitle.get(low) || null;
  };

  return { byId, kindById, resolve, candidates };
}

/** Toggles `targetId` in an objective's `depends_on`, removing any code/title aliases that resolve to `targetId`. */
export function toggleObjectiveDependency(rawObj, targetId, stores = {}) {
  const clean = stripObjectiveDisplayFields(rawObj);
  const want = trimStr(targetId);
  if (!want) return normalizeObjectiveDeps(clean.depends_on);
  const lookup = buildPrerequisiteLookup(stores);
  const tokens = normalizeObjectiveDeps(clean.depends_on);
  let removed = false;
  const kept = [];
  const seenResolved = new Set();
  for (const tok of tokens) {
    const resolvedId = trimStr(lookup.resolve(tok)?.id) || tok;
    if (resolvedId === want || tok === want) {
      removed = true;
      continue;
    }
    if (!seenResolved.has(resolvedId)) {
      seenResolved.add(resolvedId);
      kept.push(resolvedId);
    }
  }
  return removed ? kept : [...kept, want];
}

/** Evaluates a single objective record against a lookup or Map of prerequisite records. */
export function evaluateObjectiveReadiness(rawObj, lookupOrMap = new Map()) {
  const stored = stripObjectiveDisplayFields(rawObj);
  const id = trimStr(stored.id);
  const status = normStatus(stored.status || stored.lifecycle_status || 'waiting');
  const promotedOutcomeId = trimStr(stored.promoted_outcome_id);
  const depTokens = normalizeObjectiveDeps(stored.depends_on);
  const resolve =
    typeof lookupOrMap?.resolve === 'function'
      ? lookupOrMap.resolve
      : (tok) => (lookupOrMap instanceof Map ? lookupOrMap.get(tok) || null : null);

  const prerequisites = depTokens.map((tok) => {
    const target = resolve(tok);
    const resolvedId = target ? trimStr(target.id) : tok;
    const isUnlinkedPromotedObj =
      Boolean(target) &&
      lookupOrMap?.kindById?.get(resolvedId) === 'objectives' &&
      normStatus(target.status) === 'promoted';
    const targetStatus = target ? normStatus(target.status || target.lifecycle_status) : 'missing';
    const met = Boolean(target) && !isUnlinkedPromotedObj && OBJ_MET_STATUSES.has(targetStatus);
    const code = target ? trimStr(target.code) : '';
    const title = target ? trimStr(target.short_title || target.title || target.name || resolvedId) : tok;
    return {
      id: resolvedId,
      token: tok,
      title,
      code,
      label: code ? `${code} ${title}` : title,
      status: targetStatus,
      found: Boolean(target),
      met,
    };
  });

  const totalPrereqs = prerequisites.length;
  const metPrereqs = prerequisites.filter((p) => p.met).length;
  const unmetIds = prerequisites.filter((p) => !p.met).map((p) => p.id);

  let stage;
  let unlocked = false;
  if (status === 'promoted' || Boolean(promotedOutcomeId)) {
    stage = 'promoted';
  } else if (status === 'paused' || status === 'archived') {
    stage = status;
  } else if (totalPrereqs > 0) {
    unlocked = metPrereqs === totalPrereqs;
    stage = unlocked ? 'ready' : 'waiting';
  } else {
    unlocked = status === 'ready';
    stage = unlocked ? 'ready' : 'waiting';
  }

  const promotedRec = promotedOutcomeId && lookupOrMap?.byId ? lookupOrMap.byId.get(promotedOutcomeId) || null : null;
  const promotedTarget = promotedRec ? { id: trimStr(promotedRec.id), title: trimStr(promotedRec.title) } : null;

  return {
    ...stored,
    raw: stored,
    id,
    title: trimStr(stored.title || stored.name || id),
    depends_on: depTokens,
    promoted_outcome_id: promotedOutcomeId,
    stage,
    unlocked,
    total_prereqs: totalPrereqs,
    met_prereqs: metPrereqs,
    unmet_ids: unmetIds,
    prerequisites,
    promotedTarget,
  };
}

/** Computes the full non-cluttering Horizon Objectives rollup across live Mission stores. */
export function computeObjectivesRollup(stores = {}) {
  const lookup = buildPrerequisiteLookup(stores);
  const items = (Array.isArray(stores.objectives) ? stores.objectives : [])
    .filter((o) => o && typeof o === 'object' && trimStr(o.id))
    .map((o) => evaluateObjectiveReadiness(o, lookup));

  const waiting = items.filter((o) => o.stage === 'waiting');
  const ready = items.filter((o) => o.stage === 'ready');
  const promoted = items.filter((o) => o.stage === 'promoted');
  const inactive = items.filter((o) => o.stage === 'paused' || o.stage === 'archived');
  const tucked = items.filter((o) => o.stage === 'promoted' || o.stage === 'paused' || o.stage === 'archived');

  return {
    items,
    waiting,
    ready,
    promoted,
    inactive,
    tucked,
    candidates: lookup.candidates,
    summary: {
      total: items.length,
      waiting_count: waiting.length,
      ready_count: ready.length,
      promoted_count: promoted.length,
      inactive_count: inactive.length,
    },
  };
}

/** Derives a collision-safe deterministic mission ID from an objective so retries never overwrite unrelated missions. */
export function derivePromotedOutcomeId(objective, existingOutcomes = []) {
  const stored = stripObjectiveDisplayFields(objective);
  const objId = trimStr(stored.id);
  const list = Array.isArray(existingOutcomes) ? existingOutcomes : [];
  const owned = list.find((o) => objId && trimStr(o?.derived_from_objective) === objId);
  if (owned) return trimStr(owned.id);

  const takenByOther = (cand) =>
    list.some((o) => trimStr(o?.id) === cand && (!objId || trimStr(o?.derived_from_objective) !== objId));

  const explicit = trimStr(stored.promoted_outcome_id);
  if (explicit && !takenByOther(explicit)) return explicit;

  const shortSlug = objId.replace(/^obj(?:ective)?[-_]?/i, '').replace(/[^a-zA-Z0-9_-]+/g, '-');
  const baseCand = `outcome-${shortSlug || 'promoted'}`;
  if (!takenByOther(baseCand)) return baseCand;

  const fullSlug = objId.replace(/[^a-zA-Z0-9_-]+/g, '-') || 'promoted';
  let cand = `outcome-${fullSlug}`;
  let suffix = 2;
  while (takenByOther(cand)) {
    cand = `outcome-${fullSlug}-${suffix}`;
    suffix += 1;
  }
  return cand;
}

/** Builds clean stored-only `outcomes` Mission and `objectives` update payloads for 1-click promotion. */
export function buildObjectivePromotion(
  objective,
  { outcomeId = '', activeTopic = 'workspace-main', existingOutcomes = [], stores = null } = {},
) {
  const stored = stripObjectiveDisplayFields(objective);
  const objId = trimStr(stored.id);
  const outcomesList = Array.isArray(existingOutcomes)
    ? existingOutcomes
    : Array.isArray(stores?.outcomes)
      ? stores.outcomes
      : [];
  const nextOutcomeId = trimStr(outcomeId) || derivePromotedOutcomeId(stored, outcomesList);
  const alreadyExists = outcomesList.some(
    (o) => trimStr(o?.id) === nextOutcomeId && (!objId || trimStr(o?.derived_from_objective) === objId),
  );
  const lookup = buildPrerequisiteLookup(stores || { outcomes: outcomesList });
  const resolvedDeps = [];
  const seenDeps = new Set();
  for (const tok of normalizeObjectiveDeps(stored.depends_on)) {
    const depId = trimStr(lookup.resolve(tok)?.id) || tok;
    if (depId && !seenDeps.has(depId)) {
      seenDeps.add(depId);
      resolvedDeps.push(depId);
    }
  }

  const title = trimStr(stored.title || stored.name || objId);
  const topic = trimStr(stored.topic) || activeTopic;
  const revNum = Number(stored.rev ?? stored.current_version ?? 0);
  const etag = trimStr(stored.etag) || (revNum > 0 ? `rev:${revNum}` : '');

  const outcomeRecord = {
    id: nextOutcomeId,
    topic,
    title,
    short_title: trimStr(stored.short_title) || title.slice(0, 32),
    summary: trimStr(stored.summary),
    owner: trimStr(stored.owner),
    horizon: trimStr(stored.horizon),
    target_date: trimStr(stored.target_date),
    level: 'primary',
    mission_type: 'mission',
    status: 'active',
    depends_on: resolvedDeps,
    derived_from_objective: objId,
    tags: Array.isArray(stored.tags) ? [...stored.tags] : [],
    trust_status: 'not checked',
    rev: 1,
  };
  const updatedObjective = {
    ...stored,
    id: objId,
    topic,
    status: 'promoted',
    promoted_outcome_id: nextOutcomeId,
    trust_status: stored.trust_status || 'not checked',
    ...(etag ? { etag } : {}),
  };
  return { outcomeRecord, updatedObjective, alreadyExists };
}
