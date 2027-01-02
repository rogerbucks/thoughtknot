// Pure, zero-dependency Mission derived rollup engine over LIVE_MISSION_STORES (#3188).
// Computes strategy, finance, governance lenses, schedule, situations, people, proof_registry, and 5-lens atlas.

import { deriveCollectionLists } from './type-registry.mjs';
import { computeObjectivesRollup } from './objectives-derived.mjs';
import {
  computeAssetsRollup,
  computeContractsRollup,
  computeSpend12m,
  computeSpendPlan,
  detectCurrency,
  unwrapMissionRecord,
} from './mission-derived-finance.mjs';
import { buildOwnerEdges, normCurrency, resolveTodayMonth } from './mission-derived-math.mjs';

function fmtCurrency(amount, currency) {
  const n = Number(amount) || 0;
  return `${currency} ${n.toLocaleString('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 })}`;
}

const listRecords = (stores, name) =>
  (Array.isArray(stores[name]) ? stores[name] : []).map(unwrapMissionRecord).filter(Boolean);

function computeOutcomeSpecs(rawSpecs) {
  const byStatus = {};
  let requiredCount = 0;
  let desiredCount = 0;
  for (const sp of rawSpecs) {
    const kind = String(sp.kind || 'desired').toLowerCase();
    if (kind === 'required') requiredCount += 1;
    else desiredCount += 1;
    const st = String(sp.status || 'unknown').toLowerCase();
    byStatus[st] = (byStatus[st] || 0) + 1;
  }
  return {
    outcome_specs: rawSpecs,
    outcome_specs_summary: {
      total: rawSpecs.length,
      required_count: requiredCount,
      desired_count: desiredCount,
      by_status: byStatus,
    },
  };
}

function computeScheduleRollup(rawSchedule, now, today = null) {
  const nowMonth = resolveTodayMonth(today, now);
  const milestones = rawSchedule
    .map((m) => ({
      ...m,
      title: m.title || m.name || m.id,
      date: m.date || m.target_date || m.due_date || m.month || '',
    }))
    .sort((a, b) => {
      const [da, db] = [String(a.date || '').trim(), String(b.date || '').trim()];
      if (!da || !db) return da ? -1 : db ? 1 : 0;
      return da.localeCompare(db);
    });
  const dated = milestones.map((m) => String(m.date).slice(0, 7)).filter((s) => /^\d{4}-\d{2}$/.test(s));
  return { horizon_start: dated[0] || nowMonth, horizon_end: dated[dated.length - 1] || nowMonth, milestones };
}

function computeSituationsRollup(rawSituations) {
  const all = rawSituations.map((s) => ({
    ...s,
    title: s.title || s.name || s.id,
    active: s.active !== undefined ? Boolean(s.active) : String(s.status || '').toLowerCase() !== 'dormant',
  }));
  return {
    active: all.filter((s) => s.active),
    dormant: all.filter((s) => !s.active),
    all,
    parameter_catalog: [],
  };
}

function computeLenses({ goals, outcomes, outcomeSpecs, risks, issues, schedule, spendPlan }) {
  const dependencies = [];
  for (const rec of [...goals, ...outcomes, ...schedule.milestones]) {
    const needs = Array.isArray(rec.depends_on) ? rec.depends_on : Array.isArray(rec.needs) ? rec.needs : [];
    const unlocks = Array.isArray(rec.feeds_into) ? rec.feeds_into : Array.isArray(rec.unlocks) ? rec.unlocks : [];
    if (needs.length || unlocks.length) {
      dependencies.push({
        id: `dep-${rec.id}`,
        label: rec.title || rec.name || rec.id,
        needs,
        unlocks,
        owner: rec.owner || '',
        status: rec.status || 'active',
      });
    }
  }
  const cashflowGates = [
    ...schedule.milestones
      .filter((m) => m.kind === 'gate' || m.gate === true || /gate/i.test(String(m.type || '')))
      .map((m) => ({
        id: m.id,
        stage: m.stage || m.phase || 'milestone',
        gate: m.title,
        window: m.date,
        status: m.status || 'planned',
        budget_note: m.budget_note || m.note || '',
        unlocks: m.unlocks || '',
      })),
    ...spendPlan.crunch_months.map((ym) => ({
      id: `crunch-${ym}`,
      stage: 'cashflow',
      gate: `Liquidity crunch (${ym})`,
      window: ym,
      status: 'at_risk',
      budget_note: `Projected closing cash below ${fmtCurrency(spendPlan.cash_floor, spendPlan.currency)}`,
      unlocks: '',
    })),
  ];
  const scenarioAssumptions = spendPlan.scenarios.map((sc) => ({
    id: `assume-${sc.id}`,
    parameter: sc.label,
    base: `${Math.round(sc.ongoing_factor * 100)}% ongoing`,
    stress: `${Math.round(sc.one_off_factor * 100)}% one-off`,
    lean_mode: sc.id === 'lean' ? 'Active' : '—',
    confirmed: sc.id === 'base',
    impact_note: `Cash floor ${fmtCurrency(sc.cash_floor, spendPlan.currency)}`,
  }));
  const projectTolerances = outcomeSpecs
    .filter((s) => s.threshold || String(s.kind || '').toLowerCase() === 'required')
    .map((s) => ({
      id: s.id,
      dimension: s.title || s.name || s.id,
      allowed: s.threshold || 'Required floor',
      current: s.current || '—',
      status: s.status || 'unknown',
      trigger: s.flex_lever || s.why || '',
    }));

  return {
    risks,
    issues,
    dependencies,
    cashflow_gates: cashflowGates,
    scenario_assumptions: scenarioAssumptions,
    project_tolerances: projectTolerances,
  };
}

function buildProofRegistry({ assets, spendPlan, currency }) {
  const baseRows = spendPlan.monthly_by_scenario.base || [];
  const crunchList = spendPlan.crunch_months;
  return {
    'kpi-net-equity': {
      id: 'kpi-net-equity',
      title: 'Net Equity',
      headline: fmtCurrency(assets.totals.net_equity, currency),
      rows: [
        { id: 'gross', label: 'Gross Assets', value: fmtCurrency(assets.totals.gross, currency) },
        { id: 'debt', label: 'Total Debt', value: fmtCurrency(-assets.totals.debt, currency) },
        { id: 'net', label: 'Net Equity', value: fmtCurrency(assets.totals.net_equity, currency) },
      ],
      components: assets.items.map((a) => ({
        id: a.id,
        label: a.title,
        value: fmtCurrency(a.net_equity, a.currency || currency),
      })),
    },
    'kpi-cash-floor': {
      id: 'kpi-cash-floor',
      title: 'Projected Cash Floor',
      headline: fmtCurrency(spendPlan.min_closing_cash, currency),
      rows: [
        { id: 'open', label: 'Opening Liquid Cash', value: fmtCurrency(spendPlan.opening_cash, currency) },
        { id: 'floor', label: 'Threshold Floor', value: fmtCurrency(spendPlan.cash_floor, currency) },
        { id: 'crunch', label: 'Crunch Months', value: crunchList.length ? crunchList.join(', ') : 'None' },
      ],
      components: baseRows.slice(0, 12).map((r) => ({
        id: `m-${r.month}`,
        label: r.month,
        value: fmtCurrency(r.closing_cash, currency),
      })),
    },
    'kpi-ongoing-spend': {
      id: 'kpi-ongoing-spend',
      title: 'Monthly Ongoing Spend',
      headline: fmtCurrency(spendPlan.monthly_ongoing_total, currency),
      rows: spendPlan.ongoing_lines
        .filter((l) => !l.inflow)
        .map((l) => ({ id: l.id, label: l.label, value: fmtCurrency(l.monthly, l.currency || currency) })),
      components: [],
    },
    'kpi-one-off-spend': {
      id: 'kpi-one-off-spend',
      title: 'Planned One-Off Spend',
      headline: fmtCurrency(spendPlan.one_off_total, currency),
      rows: spendPlan.one_off_lines
        .filter((l) => !l.inflow)
        .map((l) => ({
          id: l.id,
          label: `${l.label} (${l.month})`,
          value: fmtCurrency(l.amount, l.currency || currency),
        })),
      components: [],
    },
  };
}

function buildAtlasLens({ id, title, icon, subtitle, kind = 'graph', nodes = [], edges = [], gaps = [] }) {
  return { id, title, icon, subtitle, kind, nodes, edges, gaps };
}

function buildConnectionAtlas({ outcomes, strategicGoals, goals, schedule, assets, spendPlan, risks, issues, people }) {
  const mkNode = (n, lane, extra = {}) => ({
    id: n.id,
    label: n.title || n.name || n.label || n.id,
    lane,
    status: n.status || 'active',
    ...extra,
  });
  const linkEdges = (list, targetField) => {
    const out = [];
    for (const r of list) {
      const targets = Array.isArray(r[targetField]) ? r[targetField] : r[targetField] ? [r[targetField]] : [];
      for (const t of targets) out.push({ from: r.id, to: String(t), label: targetField });
    }
    return out;
  };
  return {
    lenses: {
      strategy: buildAtlasLens({
        id: 'strategy',
        title: 'Strategy & Outcomes',
        icon: '🧭',
        subtitle: 'Strategic goals, outcomes, and active workstreams.',
        nodes: [
          ...strategicGoals.map((g) => mkNode(g, 'strategic_goals')),
          ...outcomes.map((o) => mkNode(o, 'outcomes')),
          ...goals.map((w) => mkNode(w, 'workstreams')),
        ],
        edges: [...linkEdges(outcomes, 'strategic_goal_id'), ...linkEdges(goals, 'outcome_id')],
      }),
      rhythm: buildAtlasLens({
        id: 'rhythm',
        title: 'Schedule & Rhythm',
        icon: '📅',
        subtitle: 'Upcoming milestones and linked workstreams.',
        nodes: [...schedule.milestones.map((m) => mkNode(m, 'milestones')), ...goals.map((w) => mkNode(w, 'goals'))],
        edges: linkEdges(schedule.milestones, 'goal_id'),
      }),
      money: buildAtlasLens({
        id: 'money',
        title: 'Money & Cashflow',
        icon: '💳',
        subtitle: 'Assets, ongoing commitments, and one-off spend.',
        kind: 'sankey',
        nodes: [
          ...assets.items.map((a) => mkNode(a, 'assets')),
          ...spendPlan.ongoing_lines.map((l) => mkNode(l, 'ongoing')),
          ...spendPlan.one_off_lines.map((l) => mkNode(l, 'one_off')),
        ],
        edges: [],
        gaps: spendPlan.crunch_months.map((m) => ({ node_id: `crunch-${m}`, label: `Cash crunch in ${m}` })),
      }),
      risk: buildAtlasLens({
        id: 'risk',
        title: 'Risks & Issues',
        icon: '⚠️',
        subtitle: 'Tracked risks, active issues, and impacted goals.',
        nodes: [
          ...risks.map((r) => mkNode(r, 'risks')),
          ...issues.map((i) => mkNode(i, 'issues')),
          ...goals.map((w) => mkNode(w, 'goals')),
        ],
        edges: [...linkEdges(risks, 'goal_id'), ...linkEdges(issues, 'goal_id')],
      }),
      people: buildAtlasLens({
        id: 'people',
        title: 'People & Ownership',
        icon: '👥',
        subtitle: 'People connected to workstreams and milestones.',
        nodes: [...people.map((p) => mkNode(p, 'people')), ...goals.map((w) => mkNode(w, 'goals'))],
        edges: buildOwnerEdges(people, goals),
      }),
    },
  };
}

/**
 * Pure, deterministic rollup engine computing the full `derived` payload from LIVE_MISSION_STORES.
 * Zero hardcoded personal data, zero network/disk I/O.
 */
export function computeMissionDerived(stores = {}, opts = {}) {
  const { now = new Date(), today = null, currency = null, primaryCurrency = null, fallbackCurrency = 'AUD' } = opts;
  const { horizonMonths = 24, cashFloor = 0 } = opts;
  const safeStores = stores && typeof stores === 'object' ? stores : {};
  const resolvedCurrency =
    normCurrency(currency, '') ||
    normCurrency(primaryCurrency, '') ||
    detectCurrency(safeStores, normCurrency(fallbackCurrency, 'AUD'));

  const strategicOutcomes = listRecords(safeStores, 'outcomes');
  const strategicGoals = listRecords(safeStores, 'strategic_goals');
  const workstreams = listRecords(safeStores, 'goals');
  const recurringItems = listRecords(safeStores, 'recurring_items');
  const risks = listRecords(safeStores, 'risks');
  const issues = listRecords(safeStores, 'issues');
  const peopleItems = listRecords(safeStores, 'people');
  const { outcome_specs: outcomeSpecs, outcome_specs_summary: outcomeSpecsSummary } = computeOutcomeSpecs(
    listRecords(safeStores, 'outcome_specs'),
  );

  const assets = computeAssetsRollup(safeStores.assets || [], resolvedCurrency);
  const spendPlan = computeSpendPlan({
    ongoingRows: safeStores.spend_ongoing || [],
    oneOffRows: safeStores.spend_one_off || [],
    assetsRollup: assets,
    currency: resolvedCurrency,
    now,
    today,
    horizonMonths,
    cashFloor,
  });
  const spend12m = computeSpend12m({ spendPlan, currency: resolvedCurrency, today, now });
  const contracts = computeContractsRollup(safeStores.contracts || [], resolvedCurrency, now, today);
  const schedule = computeScheduleRollup(listRecords(safeStores, 'schedule'), now, today);
  const objectivesRollup = computeObjectivesRollup({
    objectives: listRecords(safeStores, 'objectives'),
    outcomes: strategicOutcomes,
    strategicGoals,
    goals: workstreams,
    schedule: schedule.milestones,
  });
  const situations = computeSituationsRollup(listRecords(safeStores, 'situations'));
  const lenses = computeLenses({
    goals: workstreams,
    outcomes: strategicOutcomes,
    outcomeSpecs,
    risks,
    issues,
    schedule,
    spendPlan,
  });
  const proofRegistry = buildProofRegistry({ assets, spendPlan, currency: resolvedCurrency });
  const connectionAtlas = buildConnectionAtlas({
    outcomes: strategicOutcomes,
    strategicGoals,
    goals: workstreams,
    schedule,
    assets,
    spendPlan,
    risks,
    issues,
    people: peopleItems,
  });

  return {
    strategic_outcomes: strategicOutcomes,
    objectives: objectivesRollup.items,
    objectives_rollup: objectivesRollup,
    strategic_goals: strategicGoals,
    outcome_specs: outcomeSpecs,
    outcome_specs_summary: outcomeSpecsSummary,
    workstreams,
    recurring_items: recurringItems,
    spend_plan: spendPlan,
    spend_12m: spend12m,
    assets,
    contracts,
    lenses,
    schedule,
    situations,
    people: { items: peopleItems },
    proof_registry: proofRegistry,
    connection_atlas: connectionAtlas,
  };
}

/** Loads all 16 LIVE_MISSION_STORES from a SqliteMissionAdapter (or reuses preloadedStores) and computes derived. */
export async function loadMissionDerivedFromAdapter(adapter, opts = {}) {
  const { preloadedStores = null, ...derivedOpts } = opts;
  const stores = preloadedStores && typeof preloadedStores === 'object' ? preloadedStores : {};
  if (!preloadedStores)
    for (const storeName of deriveCollectionLists().LIVE_MISSION_STORES)
      stores[storeName] = await adapter.list({ zone: 'research', store: storeName });
  return computeMissionDerived(stores, derivedOpts);
}
