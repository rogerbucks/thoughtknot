// Generic deterministic derivation engine for ThoughtKnot Mission Studio (Q5: Option C).
// Zero personal data, zero dependencies: computes freshness TTL decay, Shape Up Hill Chart positions,
// Portfolio Map layout, and What-If parameter deltas for all workspaces.

export function computeFreshness(record, nowIso = new Date().toISOString()) {
  const status = String(record?.status || record?.lifecycle_status || 'active').toLowerCase();
  const ttlDays = status === 'paused' || status === 'reference' ? 30 : 7;
  const updatedRaw = record?.updated_at || record?.control?.updated_at || record?.last_reviewed || null;
  if (!updatedRaw) return { state: 'fresh', ageDays: 0, ttlDays };
  const diffMs = Math.max(0, Date.parse(nowIso) - Date.parse(updatedRaw));
  const ageDays = Number.isFinite(diffMs) ? Math.floor(diffMs / 86_400_000) : 0;
  const state = ageDays > ttlDays * 2 ? 'stale' : ageDays > ttlDays ? 'aging' : 'fresh';
  return { state, ageDays, ttlDays };
}

export function deriveHillPosition(goal, fallbackIndex = 0) {
  const explicit = Number(goal?.hill_pos ?? goal?.progress);
  let pos;
  if (Number.isFinite(explicit) && explicit >= 0 && explicit <= 100) {
    pos = explicit;
  } else {
    const st = String(goal?.status || goal?.lifecycle_status || 'active').toLowerCase();
    if (st === 'done' || st === 'completed' || st === 'live') pos = 94;
    else if (st === 'blocked' || st === 'seed') pos = 18;
    else if (st === 'mitigating' || st === 'in_progress') pos = 58;
    else pos = 22 + ((fallbackIndex * 17) % 66);
  }
  const phase = pos >= 88 ? 'live' : pos >= 56 ? 'downhill' : pos >= 42 ? 'crest' : 'uphill';
  return { pos, phase };
}

export function buildPortfolioGraph({ strategicGoals = [], outcomes = [], goals = [] } = {}) {
  const cols = [
    { key: 'strategy', label: 'Strategic Goals', items: strategicGoals.slice(0, 8) },
    { key: 'outcomes', label: 'Outcomes', items: outcomes.slice(0, 8) },
    { key: 'goals', label: 'Active Goals', items: goals.slice(0, 10) },
  ];
  const nodes = [];
  cols.forEach((col, ci) => {
    const x = 36 + ci * 355;
    col.items.forEach((rec, ri) => {
      nodes.push({
        id: rec.id || `${col.key}-${ri}`,
        store: col.key === 'strategy' ? 'strategic_goals' : col.key,
        col: ci,
        x,
        y: 52 + ri * 62,
        w: 300,
        h: 48,
        title: String(rec.title || rec.name || rec.id || '').slice(0, 38),
        status: String(rec.status || rec.lifecycle_status || 'active'),
        record: rec,
      });
    });
  });
  return { columns: cols.map((c, i) => ({ label: c.label, x: 36 + i * 355, count: c.items.length })), nodes };
}

export function evaluateWhatIf({ baseValue = 0, parameters = [], levers = [] } = {}) {
  let paramDelta = 0;
  for (const p of parameters) {
    const base = Number(p?.base ?? 0);
    const val = Number(p?.value ?? base);
    const weight = Number(p?.weight ?? 1);
    if (Number.isFinite(base) && Number.isFinite(val) && Number.isFinite(weight)) {
      paramDelta += (val - base) * weight;
    }
  }
  let leverDelta = 0;
  for (const l of levers) {
    if (l?.active && Number.isFinite(Number(l.impact))) {
      leverDelta += Number(l.impact);
    }
  }
  const projected = Number(baseValue || 0) + paramDelta + leverDelta;
  return {
    baseValue: Number(baseValue || 0),
    paramDelta: Math.round(paramDelta * 100) / 100,
    leverDelta: Math.round(leverDelta * 100) / 100,
    projected: Math.round(projected * 100) / 100,
  };
}
