// Pure deterministic dependency-gated Objectives readiness & promotion helper (#4000).
// Zero external dependencies and zero Node built-in imports so it runs in both Node and the browser UI.

export const OBJ_MET_STATUSES = new Set(['done', 'complete', 'completed', 'closed', 'resolved', 'shipped', 'promoted']);

const trimStr = (v) => String(v ?? '').trim();
const normStatus = (v) =>
  trimStr(v)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');

/** Normalizes `depends_on` from an array of IDs or comma-separated string into unique non-empty IDs. */
export function normalizeObjectiveDeps(val) {
  const raw = Array.isArray(val) ? val : typeof val === 'string' ? val.split(',') : [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const id = trimStr(item);
    if (id && !seen.has(id)) {
      seen.add(id);
      out.push(id);
    }
  }
  return out;
}

/** Evaluates a single objective record against a Map of prerequisite records by ID. */
export function evaluateObjectiveReadiness(rawObj, lookupById = new Map()) {
  const obj = rawObj && typeof rawObj === 'object' ? rawObj : {};
  const id = trimStr(obj.id);
  const status = normStatus(obj.status || obj.lifecycle_status || 'waiting');
  const promotedOutcomeId = trimStr(obj.promoted_outcome_id);
  const depIds = normalizeObjectiveDeps(obj.depends_on);

  const prerequisites = depIds.map((depId) => {
    const target = lookupById.get(depId) || null;
    const targetStatus = target ? normStatus(target.status || target.lifecycle_status) : 'missing';
    const met = Boolean(target) && OBJ_MET_STATUSES.has(targetStatus);
    return {
      id: depId,
      title: target ? trimStr(target.short_title || target.title || target.name || depId) : depId,
      code: target ? trimStr(target.code) : '',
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

  return {
    ...obj,
    id,
    title: trimStr(obj.title || obj.name || id),
    depends_on: depIds,
    promoted_outcome_id: promotedOutcomeId,
    stage,
    unlocked,
    total_prereqs: totalPrereqs,
    met_prereqs: metPrereqs,
    unmet_ids: unmetIds,
    prerequisites,
  };
}

/** Computes the full non-cluttering Horizon Objectives rollup across live Mission stores. */
export function computeObjectivesRollup({
  objectives = [],
  outcomes = [],
  strategicGoals = [],
  goals = [],
  schedule = [],
} = {}) {
  const lookup = new Map();
  for (const list of [outcomes, strategicGoals, goals, schedule, objectives]) {
    for (const rec of Array.isArray(list) ? list : []) {
      const id = trimStr(rec?.id);
      if (id && !lookup.has(id)) lookup.set(id, rec);
    }
  }

  const items = (Array.isArray(objectives) ? objectives : [])
    .filter((o) => o && typeof o === 'object' && trimStr(o.id))
    .map((o) => evaluateObjectiveReadiness(o, lookup));

  const waiting = items.filter((o) => o.stage === 'waiting');
  const ready = items.filter((o) => o.stage === 'ready');
  const promoted = items.filter((o) => o.stage === 'promoted');
  const inactive = items.filter((o) => o.stage === 'paused' || o.stage === 'archived');

  return {
    items,
    waiting,
    ready,
    promoted,
    inactive,
    summary: {
      total: items.length,
      waiting_count: waiting.length,
      ready_count: ready.length,
      promoted_count: promoted.length,
      inactive_count: inactive.length,
    },
  };
}

/** Builds the primary `outcomes` Mission record and updated `objectives` record for 1-click promotion. */
export function buildObjectivePromotion(objective, { outcomeId, activeTopic = 'workspace-main' } = {}) {
  const obj = objective && typeof objective === 'object' ? objective : {};
  const objId = trimStr(obj.id);
  const nextOutcomeId =
    trimStr(outcomeId) ||
    trimStr(obj.promoted_outcome_id) ||
    `outcome-${objId.replace(/^obj(?:ective)?[-_]?/i, '') || 'promoted'}`;
  const title = trimStr(obj.title || obj.name || objId);
  const topic = trimStr(obj.topic) || activeTopic;
  const outcomeRecord = {
    id: nextOutcomeId,
    topic,
    title,
    short_title: trimStr(obj.short_title) || title.slice(0, 32),
    summary: trimStr(obj.summary),
    owner: trimStr(obj.owner),
    horizon: trimStr(obj.horizon),
    target_date: trimStr(obj.target_date),
    level: 'primary',
    mission_type: 'mission',
    status: 'active',
    depends_on: normalizeObjectiveDeps(obj.depends_on),
    derived_from_objective: objId,
    tags: Array.isArray(obj.tags) ? [...obj.tags] : [],
    trust_status: 'not checked',
    rev: 1,
  };
  const revNum = Number(obj.rev ?? obj.current_version ?? 0);
  const etag = trimStr(obj.etag) || (revNum > 0 ? `rev:${revNum}` : '');
  const updatedObjective = {
    ...obj,
    id: objId,
    topic,
    status: 'promoted',
    promoted_outcome_id: nextOutcomeId,
    trust_status: obj.trust_status || 'not checked',
    ...(etag ? { etag } : {}),
  };
  return { outcomeRecord, updatedObjective };
}
