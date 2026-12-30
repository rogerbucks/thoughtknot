// Pure deterministic work-back graph & readiness classifier (zero external deps, zero Node built-ins).
// Safe for both Node ESM imports and direct browser/MCP App HTML inlining.

export const WB_MET = new Set(['done', 'complete', 'completed', 'closed', 'resolved', 'shipped', 'archived']);
export const WB_BLOCKED = new Set(['blocked', 'at_risk', 'slipped', 'waiting', 'gated', 'on_hold']);
export const WB_UNKNOWN = new Set(['unknown', 'undecided', 'tbd', 'unconfirmed']);
export const WB_GOAL_STORES = ['goals', 'strategic_goals', 'outcomes'];
const INGEST_STORES = [...WB_GOAL_STORES, 'outcome_specs', 'now', 'schedule', 'risks', 'issues', 'decisions', 'items'];
const DAY_MS = 86_400_000;

export const wbStr = (v) => String(v || '').trim();
export const wbKey = (v) =>
  wbStr(v)
    .toLowerCase()
    .replace(/[\s-]+/g, '_');
export const wbArr = (v) =>
  Array.isArray(v) ? v.map(wbStr).filter(Boolean) : typeof v === 'string' && v.trim() ? [wbStr(v)] : [];
export const wbAddTo = (m, k, v) => (m.has(k) ? m.get(k) : m.set(k, new Set()).get(k)).add(v);

export function wbIsoDate(v) {
  const s = wbStr(v);
  const m = /^(\d{4}-\d{2}-\d{2})/.exec(s);
  if (m) return m[1];
  const ms = s ? Date.parse(s) : NaN;
  return Number.isFinite(ms) ? new Date(ms).toISOString().slice(0, 10) : '';
}

function isoMs(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(wbStr(iso));
  return m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : null;
}

export const wbAddDays = (iso, d) =>
  isoMs(iso) === null ? '' : new Date(isoMs(iso) + d * DAY_MS).toISOString().slice(0, 10);

export const wbDiffDays = (a, b) =>
  isoMs(a) === null || isoMs(b) === null ? null : Math.round((isoMs(b) - isoMs(a)) / DAY_MS);

function isBlockerRec(n) {
  if (WB_MET.has(n.status)) return false;
  if (n.store === 'issues') return true;
  const sev = wbKey(n.raw?.severity || n.raw?.impact || n.impact);
  return n.store === 'risks' && (sev === 'high' || sev === 'critical' || WB_BLOCKED.has(n.status));
}

export function wbNormNode(raw, store) {
  const r = raw && typeof raw === 'object' ? raw : {};
  const eff = wbKey(r.effort);
  const d = Number(r.duration_days ?? r.durationDays);
  const durationDays = Number.isFinite(d) && d > 0 ? Math.ceil(d) : eff === 'high' ? 5 : eff === 'medium' ? 3 : 1;
  return {
    id: wbStr(r.id),
    store,
    title: wbStr(r.title || r.name || r.question || r.term || r.id),
    status: wbKey(r.status || r.lifecycle_status || r.state || r.kanban_lane),
    owner: wbStr(r.owner || r.assignee),
    area: wbStr(r.area || r.topic),
    due: wbIsoDate(r.due || r.due_date || r.target_date || r.deadline || r.end_date),
    durationDays,
    effort: eff,
    impact: wbKey(r.impact),
    raw: r,
  };
}

export function classifyWorkbackReadiness(node, { blockerIds = [], unmetPrereqIds = [], today = '' } = {}) {
  const st = wbKey(node?.status);
  const r = node?.raw && typeof node.raw === 'object' ? node.raw : {};
  const missingFields = [
    !st && 'status',
    !wbStr(node?.owner) && 'owner',
    !wbIsoDate(node?.due) && 'target date',
  ].filter(Boolean);
  const floorOpen =
    wbKey(r.floor_status) === 'unconfirmed' ||
    wbKey(r.required_floor_status) === 'unconfirmed' ||
    r.floor_confirmed === false ||
    wbKey(r.condition) === 'unknown';
  const missingFacts = wbArr(r.missing_facts || r.missing_fields);

  if (WB_MET.has(st)) return { state: 'met', label: 'Met', reasons: ['Marked complete'], missingFields };
  if (WB_BLOCKED.has(st) || blockerIds.length) {
    const reasons = [
      WB_BLOCKED.has(st) && `Status is ${st.replace(/_/g, ' ')}`,
      blockerIds.length && `Blocked by ${blockerIds.join(', ')}`,
    ].filter(Boolean);
    return { state: 'blocked', label: 'Blocked', reasons, missingFields };
  }
  if (WB_UNKNOWN.has(st) || floorOpen || missingFacts.length || missingFields.length === 3) {
    const reasons = [
      WB_UNKNOWN.has(st) && 'Status is unknown or undecided',
      floorOpen && 'Required floor is unconfirmed',
      missingFacts.length && `Missing facts: ${missingFacts.join(', ')}`,
      missingFields.length === 3 && 'Missing status, owner, and target date',
    ].filter(Boolean);
    return { state: 'unknown', label: 'Unknown', reasons, missingFields };
  }
  if (unmetPrereqIds.length) {
    return {
      state: 'gap',
      label: 'Gap — needs prerequisites',
      reasons: [`Waiting on ${unmetPrereqIds.length} unmet prerequisite(s)`],
      missingFields,
    };
  }
  const reasons = ['All prerequisites met'];
  if (today && node?.due && wbDiffDays(today, wbIsoDate(node.due)) < 0) reasons.push('Past target date');
  return { state: 'actionable', label: 'Ready now', reasons, missingFields };
}

export function buildWorkbackGraph({ stores = {}, relations = [] } = {}) {
  const nodesById = new Map();
  const prereqsOf = new Map();
  const dependentsOf = new Map();
  const blockersOf = new Map();
  const areaGroups = new Map();
  const supportsEdges = [];
  const contradictEdges = [];
  const addP = (p, t) => {
    if (!p || !t || p === t || !nodesById.has(p) || !nodesById.has(t)) return;
    wbAddTo(prereqsOf, t, p);
    wbAddTo(dependentsOf, p, t);
  };
  const addB = (b, t) => {
    if (!b || !t || b === t || !nodesById.has(b) || !nodesById.has(t)) return;
    if (!WB_MET.has(nodesById.get(b).status)) wbAddTo(blockersOf, t, b);
  };

  for (const s of INGEST_STORES) {
    for (const raw of Array.isArray(stores[s]) ? stores[s] : []) {
      const n = wbNormNode(raw, s);
      if (!n.id || nodesById.has(n.id)) continue;
      nodesById.set(n.id, n);
      if (n.area && n.area !== 'workspace-main') wbAddTo(areaGroups, n.area, n.id);
    }
  }
  for (const n of nodesById.values()) {
    const r = n.raw;
    for (const p of wbArr(r.depends_on || r.needs || r.prerequisites || r.requires)) addP(p, n.id);
    for (const t of wbArr(r.feeds_into || r.unlocks || r.enables)) addP(n.id, t);
    const gRefs = wbArr(r.goal_ids || r.outcome_ids);
    for (const g of gRefs) {
      if (isBlockerRec(n)) addB(n.id, g);
      else if (!WB_GOAL_STORES.includes(n.store)) addP(n.id, g);
    }
    for (const a of wbArr(r.affects || r.blocks)) if (isBlockerRec(n)) addB(n.id, a);
    if (!gRefs.length && !WB_GOAL_STORES.includes(n.store) && n.area && n.area !== 'workspace-main') {
      for (const peer of areaGroups.get(n.area) || []) {
        if (!WB_GOAL_STORES.includes(nodesById.get(peer)?.store)) continue;
        if (isBlockerRec(n)) addB(n.id, peer);
        else addP(n.id, peer);
      }
    }
  }
  for (const rel of Array.isArray(relations) ? relations : []) {
    const from = wbStr(rel?.from);
    const to = wbStr(rel?.to);
    const type = wbKey(rel?.type || rel?.relation || rel?.kind || rel?.label);
    if (!from || !to) continue;
    if (['depends_on', 'requires', 'needs', 'derived_from'].includes(type)) addP(to, from);
    else if (['enables', 'unlocks', 'feeds_into'].includes(type)) {
      addP(from, to);
      supportsEdges.push({ from, to, type, why: wbStr(rel?.why) });
    } else if (type === 'supports') {
      supportsEdges.push({ from, to, type, why: wbStr(rel?.why) });
      if (nodesById.has(from) && nodesById.has(to) && !WB_GOAL_STORES.includes(nodesById.get(from).store)) {
        addP(from, to);
      }
    } else if (type === 'blocks') addB(from, to);
    else if (type === 'contradicts') contradictEdges.push({ from, to, type, why: wbStr(rel?.why) });
  }
  return {
    nodesById,
    nodes: [...nodesById.values()],
    prereqsOf,
    dependentsOf,
    blockersOf,
    supportsEdges,
    contradictEdges,
    areaGroups,
  };
}
